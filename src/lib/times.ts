/** Older recipes have the middle of a range as their timer, such as 17 min 30 sec for 15-20 min. */
export const tidyTimer = (secs: number) => (secs >= 600 && secs % 60 ? Math.floor(secs / 300) * 300 : secs);

/** Whether an instruction already says how long: "for 10 minutes", "an hour". */
export const statesTime = (text: string) => /(?:\b|\d)(?:min(?:ute)?s?|hours?|hrs?)\b|\d\s*sec(?:ond)?s?\b/i.test(text);

// The rules for running timers. No screen, sound or storage here, so they can be tested.

export interface Reminder { every?: number; after?: number; text: string } // seconds after the start

export interface Timer {
	id: string;
	recipeId: string;
	stepId: string;
	timerId?: string; // StepTimer id, as a step can hold two. Missing on timers saved by older versions.
	label: string;
	endsAt: number;
	total: number; // seconds, including any time added
	nudge?: { after: number; text: string; sign?: string };
	reminders?: Reminder[];
	cues?: Cue[];
	more?: number;
	seen?: number; // reminders up to this moment have been dealt with
	quiet?: number; // alarms up to this moment have been silenced
	href: string; // cook view this timer was started from
}

/** What to do when the timer shows `left` seconds; 0 is the end. `stepId` is where to do it. */
export interface Cue { left: number; text: string; stepId?: string; done?: boolean }

export interface Due { at: number; text: string; cue?: Cue }
export type NewTimer = Omit<Timer, 'id' | 'endsAt'>;

const UNDO_SECS = 60;
const MAX_REMINDER_ALERTS = 8;

/** The same timer whichever step shows it: timer ids are unique in a recipe. */
export const keyOf = (t: { recipeId: string; stepId: string; timerId?: string }) => `${t.recipeId}/${t.timerId ?? t.stepId}`;

export const startOf = (t: Timer) => t.endsAt - t.total * 1000;
export const isOver = (t: Timer, now: number) => now >= t.endsAt;
/** Just tapped, so stopping it means it was a mistake. */
export const isFresh = (t: Timer, now: number) => !isOver(t, now) && !t.seen && now - startOf(t) < Math.min(UNDO_SECS, t.total / 3) * 1000;

export function readSaved(json: string | null, now: number, keepMs: number): Timer[] {
	try {
		const saved = JSON.parse(json ?? '[]');
		if (!Array.isArray(saved)) return [];
		return saved.filter(t => t && typeof t.id === 'string' && typeof t.recipeId === 'string' && typeof t.stepId === 'string'
			&& Number.isFinite(t.endsAt) && t.total > 0 && now - t.endsAt < keepMs);
	} catch { return []; }
}

/** Without a timer id, a step's most useful timer. */
export function findTimer(list: Timer[], recipeId: string, stepId: string, timerId?: string): Timer | undefined {
	const own = list.filter(t => t.recipeId === recipeId);
	if (!timerId) return own.find(t => t.stepId === stepId);
	return own.find(t => t.timerId === timerId) ?? own.find(t => !t.timerId && t.stepId === stepId);
}

/** Null if it may not start: already going, or it has to wait for the timer before it in the step. */
export function begin(list: Timer[], timer: NewTimer, now: number, after?: string): { started: Timer; list: Timer[]; cleared: Timer[] } | null {
	const { recipeId, stepId, timerId } = timer;
	const same = timerId ? list.find(t => t.recipeId === recipeId && t.timerId === timerId) : findTimer(list, recipeId, stepId);
	if (same && !isOver(same, now)) return null;
	const first = after && list.find(t => t.recipeId === recipeId && t.timerId === after);
	if (first && !isOver(first, now)) return null;
	const cleared = list.filter(t => t === same || t === first || (t.recipeId === recipeId && t.stepId === stepId && isOver(t, now)));
	const started = { ...timer, id: [recipeId, stepId, timerId].filter(Boolean).join('/'), endsAt: now + timer.total * 1000 };
	return { started, cleared, list: [...list.filter(t => !cleared.includes(t)), started] };
}

/** Adds to the time left, or runs again for that long if it had ended. */
export function extend(t: Timer, secs: number, now: number): Timer {
	const over = isOver(t, now);
	const endsAt = (over ? now : t.endsAt) + secs * 1000;
	return { ...t, endsAt, total: (endsAt - startOf(t)) / 1000, ...(over ? { seen: now } : {}) };
}

/** Keeps what to do at a given moment with the timer, so it is still known on another page or a locked phone. */
export function withCue(t: Timer, cue: Cue): Timer {
	const old = t.cues?.find(c => c.left === cue.left);
	if (old && old.text === cue.text && old.stepId === cue.stepId) return t;
	return { ...t, cues: [...(t.cues ?? []).filter(c => c !== old), { ...cue, ...(old?.done ? { done: true } : {}) }] };
}

const remindersOf = (t: Timer): Reminder[] => [...(t.nudge ? [t.nudge] : []), ...(t.reminders ?? [])];
// Nobody needs to open the oven for a repeat job in its last minute
const lastRepeat = (t: Timer) => t.endsAt - 60_000;
const cueAt = (t: Timer, c: Cue) => t.endsAt - c.left * 1000;
const liveCues = (t: Timer) => (t.cues ?? []).filter(c => c.left > 0 && !c.done && cueAt(t, c) > startOf(t));

/** The oldest job that has come up and not been dealt with. A repeating job left undone counts once. */
export function due(t: Timer, now: number): Due | null {
	if (isOver(t, now)) return null;
	const start = startOf(t);
	const found: Due[] = liveCues(t).map(cue => ({ at: cueAt(t, cue), text: cue.text, cue }));
	for (const r of remindersOf(t)) {
		if (r.after) found.push({ at: start + r.after * 1000, text: r.text });
		if (r.every) {
			const times = Math.floor((Math.min(now, lastRepeat(t)) - start) / (r.every * 1000));
			if (times > 0) found.push({ at: start + times * r.every * 1000, text: r.text });
		}
	}
	return found.filter(d => d.at <= now && d.at > (t.seen ?? 0)).sort((a, b) => a.at - b.at)[0] ?? null;
}

export function dealtWith(t: Timer, d: Due): Timer {
	return { ...t, seen: Math.max(t.seen ?? 0, d.at), ...(d.cue ? { cues: t.cues?.map(c => (c.left === d.cue!.left ? { ...c, done: true } : c)) } : {}) };
}

/** For a pan that has room for one: a running timer before a finished one, soonest first, then the latest to finish. */
export const mattersMost = (now: number) => (a: { endsAt: number }, b: { endsAt: number }) => {
	const aOver = now >= a.endsAt, bOver = now >= b.endsAt;
	return aOver !== bOver ? +aOver - +bOver : aOver ? b.endsAt - a.endsAt : a.endsAt - b.endsAt;
};

/** Seconds to add when it is not ready yet. */
export const moreFor = (t: { more?: number; total: number }) =>
	t.more || (t.total <= 120 ? 30 : t.total <= 600 ? 120 : t.total <= 3600 ? 300 : 600);

export const endText = (t: Timer) => t.cues?.find(c => c.left === 0)?.text;
/** Always says which food. */
export const titled = (label: string, text: string) => (text.toLowerCase().includes(label.toLowerCase()) ? text : `${label}: ${text}`);

/** Everything a locked phone should still be told about, the end first. */
export function alertsFor(t: Timer, now: number): { title: string; at: number }[] {
	const jobs = liveCues(t).map(c => ({ title: titled(t.label, c.text), at: cueAt(t, c) }));
	for (const r of remindersOf(t)) {
		if (r.after) jobs.push({ title: titled(t.label, r.text), at: startOf(t) + r.after * 1000 });
		if (r.every) for (let at = startOf(t) + r.every * 1000; at <= lastRepeat(t); at += r.every * 1000) jobs.push({ title: titled(t.label, r.text), at });
	}
	const coming = jobs.filter(j => j.at > now && j.at < t.endsAt && j.at > (t.seen ?? 0)).sort((a, b) => a.at - b.at).slice(0, MAX_REMINDER_ALERTS);
	return [{ title: titled(t.label, endText(t) ?? "time's up"), at: t.endsAt }, ...coming];
}

export function fmtClock(secs: number): string {
	const left = Math.max(0, Math.ceil(secs));
	const h = Math.floor(left / 3600);
	const m = Math.floor((left % 3600) / 60);
	const s = String(left % 60).padStart(2, '0');
	return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function fmtDuration(secs: number): string {
	const h = Math.floor(secs / 3600);
	const m = Math.floor((secs % 3600) / 60);
	const s = secs % 60;
	return [h && `${h} hr`, m && `${m} min`, s && `${s} sec`].filter(Boolean).join(' ');
}
