// Kitchen timers. They live outside any one page and are saved on the phone, so they
// survive a refresh, a trip back to the ingredients, or opening another recipe.

import { untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { askForAlerts, syncAlerts } from './alerts';
import type { StepTimer } from './recipes';
import { begin, dealtWith, due, endText, extend, findTimer, fmtClock, isFresh, isOver, keyOf, moreFor, readSaved, titled, withCue, type Cue, type NewTimer, type Timer } from './times';

export { fmtDuration, type Timer } from './times';

const KEY = 'sous-timers';
const DONE_KEY = 'sous-timers-done';
const KEEP_FINISHED_MS = 6 * 60 * 60 * 1000;
const RING_FOR_MS = 3 * 60 * 1000;
const RING_EVERY_MS = 2000;
const SEEN_AFTER_MS = 1500;

let list = $state<Timer[]>([]);
let now = $state(Date.now());
// Timers that have run and been cleared, so a step does not offer them as if they were new
let done = $state<Record<string, number>>({});
// Timers whose button or band is in front of the cook now
const showing = new SvelteMap<string, number>();
const mounted = new Map<string, number>();

let audio: AudioContext | null = null;
let lastRing = 0;
const ringingSince = new Map<string, number>();

// "playback" lets the alarm sound on iPhones with the silent switch on (where supported)
function setAudioSession(type: 'playback' | 'auto') {
	const session = (navigator as { audioSession?: { type: string } }).audioSession;
	if (session && session.type !== type) session.type = type;
}

// Browsers only allow sound after a tap, so this runs on every tap until it works
function unlockAudio() {
	try {
		audio ??= new AudioContext();
		if (audio.state !== 'running') void audio.resume();
	} catch { /* no sound available */ }
}

function beep() {
	navigator.vibrate?.([300, 150, 300]);
	if (!audio || audio.state !== 'running') return;
	setAudioSession('playback');
	for (let i = 0; i < 3; i++) {
		const at = audio.currentTime + i * 0.25;
		const tone = audio.createOscillator();
		const volume = audio.createGain();
		tone.type = 'square';
		tone.frequency.value = 880;
		volume.gain.setValueAtTime(0.0001, at);
		volume.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
		volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
		tone.connect(volume).connect(audio.destination);
		tone.start(at);
		tone.stop(at + 0.2);
	}
}

/** A reminder has come up, or the timer has reached a moment to do something. */
export const isNudging = (t: Timer) => !!due(t, now);
/** What that reminder says. */
export const nudgeText = (t: Timer) => due(t, now)?.text;

const reminded = new Set<string>();

function rings(t: Timer): string | null {
	const job = due(t, now);
	const at = isOver(t, now) ? t.endsAt : job?.cue ? job.at : null;
	return at === null || at <= (t.quiet ?? 0) ? null : `${t.id} ${at}`;
}

function tick() {
	now = Date.now();
	for (const t of list) {
		const job = due(t, now);
		const key = job && `${t.id} ${job.at}`;
		if (!key || job.cue || reminded.has(key)) continue;
		reminded.add(key);
		// Not again after a refresh later on
		if (now - job.at > 60_000) continue;
		lastRing = now;
		beep();
	}
	const ringing = list.filter(t => {
		const key = rings(t);
		if (!key) return false;
		if (!ringingSince.has(key)) ringingSince.set(key, now);
		return now - ringingSince.get(key)! < RING_FOR_MS;
	});
	if (ringing.length && now - lastRing >= RING_EVERY_MS) {
		lastRing = now;
		beep();
	} else if (!ringing.length && lastRing && now - lastRing >= RING_EVERY_MS) {
		lastRing = 0;
		setAudioSession('auto');
	}
}

function save() {
	try {
		localStorage.setItem(KEY, JSON.stringify(list));
		localStorage.setItem(DONE_KEY, JSON.stringify(done));
	} catch { /* storage full or blocked */ }
}

function load() {
	try {
		list = readSaved(localStorage.getItem(KEY), Date.now(), KEEP_FINISHED_MS);
		const saved = JSON.parse(localStorage.getItem(DONE_KEY) ?? '{}') ?? {};
		done = Object.fromEntries(Object.entries(saved).filter(([, at]) => Date.now() - Number(at) < KEEP_FINISHED_MS)) as Record<string, number>;
	} catch { done = {}; }
}

export interface Call { timer: Timer; over: boolean; at: number; text: string }

const byId = (id: string) => list.find(t => t.id === id);

function change(id: string, to: (t: Timer) => Timer, tellPhone = true) {
	const before = byId(id);
	if (!before) return;
	const after = to(before);
	if (after === before) return;
	list = list.map(t => (t.id === id ? after : t));
	save();
	tick();
	if (tellPhone) void syncAlerts(id, () => byId(id));
}

export const timers = {
	get list() { return list; },
	get now() { return now; },
	find: (recipeId: string, stepId: string, timerId?: string) => findTimer(list, recipeId, stepId, timerId),
	/** It has run and been cleared. */
	isDone: (recipeId: string, stepId: string, timerId?: string) => keyOf({ recipeId, stepId, timerId }) in done,
	/** `after`: the id of the timer before it in the same step, which has to end first. */
	start(timer: NewTimer, after?: string) {
		unlockAudio();
		now = Date.now();
		const next = begin(list, timer, now, after);
		if (!next) return;
		const { id } = next.started;
		done = { ...done, ...Object.fromEntries(next.cleared.map(t => [keyOf(t), now])) };
		list = next.list;
		save();
		tick();
		const allowed = askForAlerts();
		for (const t of next.cleared) if (t.id !== id) void syncAlerts(t.id, () => byId(t.id));
		void syncAlerts(id, () => byId(id), allowed);
	},
	startStep(spec: StepTimer, from: { recipeId: string; stepId: string; href: string }, seconds = spec.seconds, after?: string) {
		timers.start({ ...from, timerId: spec.id, label: spec.name, total: seconds, reminders: spec.reminders, more: spec.more }, after);
	},
	/** "Not ready yet": also works once the timer has been cleared. */
	more(spec: StepTimer, from: { recipeId: string; stepId: string; href: string }) {
		const timer = findTimer(list, from.recipeId, from.stepId, spec.id);
		const secs = moreFor(timer ?? { more: spec.more, total: spec.seconds });
		if (timer) timers.extend(timer.id, secs);
		else timers.startStep({ ...spec, reminders: undefined }, from, secs);
	},
	extend(id: string, secs: number) {
		unlockAudio();
		now = Date.now();
		change(id, t => extend(t, secs, now));
	},
	/** Just after a start this undoes it. Later, it means the food is done. */
	stop(id: string) {
		const timer = byId(id);
		if (!timer) return;
		now = Date.now();
		if (!isFresh(timer, now)) done = { ...done, [keyOf(timer)]: now };
		list = list.filter(t => t.id !== id);
		save();
		tick();
		void syncAlerts(id, () => byId(id));
	},
	/** The reminder on show has been dealt with. */
	remindedOf(id: string) {
		change(id, t => { const job = due(t, now); return job ? dealtWith(t, job) : t; });
	},
	/** What to do when the timer shows `left` seconds. */
	cue(id: string, cue: Cue) { untrack(() => change(id, t => withCue(t, cue))); },
	/** What the cook has to be told now, because it is not in front of them. A finished timer comes before a job. */
	get calls(): Call[] {
		return list.flatMap((timer): Call[] => {
			const over = isOver(timer, now);
			const job = due(timer, now);
			const at = over ? timer.endsAt : job?.at;
			if (!at || at <= (timer.quiet ?? 0) || showing.has(keyOf(timer))) return [];
			return [{ timer, over, at, text: titled(timer.label, over ? endText(timer) ?? "time's up" : job!.text) }];
		}).sort((a, b) => +b.over - +a.over || a.at - b.at);
	},
	mount(key: string) {
		mounted.set(key, (mounted.get(key) ?? 0) + 1);
		return () => { const n = mounted.get(key)! - 1; if (n) mounted.set(key, n); else mounted.delete(key); };
	},
	/** Call while the timer is in front of the cook. Moving on clears what they have seen. */
	show(key: string) {
		untrack(() => showing.set(key, (showing.get(key) ?? 0) + 1));
		const since = Date.now();
		return () => {
			const n = showing.get(key)! - 1;
			if (n) { showing.set(key, n); return; }
			showing.delete(key);
			const timer = list.find(t => keyOf(t) === key);
			const at = timer && (isOver(timer, now) ? timer.endsAt : due(timer, now)?.at);
			// Scrolling past is not seeing it
			if (!timer || !at || (at > (timer.quiet ?? 0) && Date.now() - Math.max(since, at) < SEEN_AFTER_MS)) return;
			if (isOver(timer, now)) timers.stop(timer.id);
			else timers.remindedOf(timer.id);
		};
	},
	/** The cook is on the way to it: no more noise, and nothing left behind on screens that do not show it. */
	answer(id: string) {
		const timer = byId(id);
		if (!timer) return;
		if (mounted.has(keyOf(timer))) change(id, t => ({ ...t, quiet: now }), false);
		else if (isOver(timer, now)) timers.stop(id);
		else timers.remindedOf(id);
	},
	/** Call once from the root layout. Returns the clean-up. */
	run() {
		load();
		tick();
		const interval = setInterval(tick, 500);
		const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === DONE_KEY) load(); };
		window.addEventListener('storage', onStorage);
		window.addEventListener('pointerdown', unlockAudio);
		document.addEventListener('visibilitychange', tick);
		return () => {
			clearInterval(interval);
			window.removeEventListener('storage', onStorage);
			window.removeEventListener('pointerdown', unlockAudio);
			document.removeEventListener('visibilitychange', tick);
		};
	}
};

/** Attach to an element to hear when it comes on screen, and when it has gone completely. */
export const onScreen = (set: (visible: boolean) => void) => (node: Element) => {
	const watch = new IntersectionObserver(([e]) => {
		if (e.intersectionRatio >= 0.6) set(true);
		else if (!e.isIntersecting) set(false);
	}, { threshold: [0, 0.6] });
	watch.observe(node);
	return () => watch.disconnect();
};

type Go = (timer: Timer) => void;
let opener: Go | null = null;

function goTo(timer: Timer) {
	if (opener) { opener(timer); return; }
	place.save(timer.recipeId, timer.stepId);
	location.href = timer.href;
}

// The choices shown after tapping a running timer, so that none is stopped by accident
let asking = $state<{ id: string; go: (() => void) | null } | null>(null);

export const timerMenu = {
	get timer() { return asking && list.find(t => t.id === asking!.id); },
	get fresh() { const t = timerMenu.timer; return !!t && isFresh(t, now); },
	get canGo() { return !!asking?.go; },
	/** A finished timer has nothing to ask, so it goes straight there. Pass null for `go` when the cook is already at the step. */
	open(timer: Timer, go: (() => void) | null = () => goTo(timer)) {
		if (isOver(timer, now)) { go?.(); timers.answer(timer.id); return; }
		asking = { id: timer.id, go };
	},
	/** The page's own way to show a timer's step. Returns the clean-up. */
	goWith(go: Go) { opener = go; return () => { if (opener === go) opener = null; }; },
	/** To the step where a finished timer or reminder is dealt with. */
	answer(timer: Timer) {
		const stepId = (isOver(timer, now) ? timer.cues?.find(c => c.left === 0) : due(timer, now)?.cue)?.stepId;
		timers.answer(timer.id);
		goTo(stepId ? { ...timer, stepId } : timer);
	},
	close() { asking = null; },
	go() { const go = asking?.go; asking = null; go?.(); },
	extend(secs: number) { const id = asking?.id; asking = null; if (id) timers.extend(id, secs); },
	stop() { const id = asking?.id; asking = null; if (id) timers.stop(id); }
};

export const fmtCountdown = (timer: Timer, at: number) => fmtClock((timer.endsAt - at) / 1000);

// Where the cook had got to in each recipe, so a refresh does not send them back to step 1
const PLACE_KEEP_MS = 6 * 60 * 60 * 1000;
const placeKey = (recipeId: string) => `sous-place:${recipeId}`;

export const place = {
	save(recipeId: string, stepId: string) {
		try { localStorage.setItem(placeKey(recipeId), JSON.stringify({ stepId, at: Date.now() })); } catch { /* blocked */ }
	},
	get(recipeId: string): string | null {
		try {
			const p = JSON.parse(localStorage.getItem(placeKey(recipeId)) ?? 'null');
			return p && Date.now() - p.at < PLACE_KEEP_MS ? p.stepId : null;
		} catch { return null; }
	},
	clear(recipeId: string) {
		try { localStorage.removeItem(placeKey(recipeId)); } catch { /* blocked */ }
		done = Object.fromEntries(Object.entries(done).filter(([key]) => !key.startsWith(`${recipeId}/`)));
		save();
	}
};

// An alert tapped while Sous was closed opens it with the timer's id, before any page has read its place
if (typeof window !== 'undefined' && location.hash.startsWith('#timer=')) {
	const id = decodeURIComponent(location.hash.slice(7));
	const timer = readSaved(localStorage.getItem(KEY), Date.now(), KEEP_FINISHED_MS).find(t => t.id === id);
	if (timer) place.save(timer.recipeId, timer.stepId);
	history.replaceState(history.state, '', location.pathname + location.search);
}
