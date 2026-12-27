// Kitchen timers. They live outside any one page and are saved on the phone, so they
// survive a refresh, a trip back to the ingredients, or opening another recipe.

import { alertWhenDone, cancelAlert } from './alerts';

export interface Timer {
	id: string; // recipe id + step id
	recipeId: string;
	stepId: string;
	label: string;
	endsAt: number;
	total: number; // seconds
	nudge?: { after: number; text: string; sign?: string }; // seconds after the start
	href: string; // cook view this timer was started from
}

const KEY = 'sous-timers';
const KEEP_FINISHED_MS = 6 * 60 * 60 * 1000;
const RING_FOR_MS = 3 * 60 * 1000;
const RING_EVERY_MS = 2000;

let list = $state<Timer[]>([]);
let now = $state(Date.now());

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

export const nudgeAt = (t: Timer) => (t.nudge ? t.endsAt - (t.total - t.nudge.after) * 1000 : Infinity);

/** The reminder has come and the timer is still going. */
export const isNudging = (t: Timer) => now >= nudgeAt(t) && now < t.endsAt;

const nudged = new Set<string>();

function tick() {
	now = Date.now();
	for (const t of list) {
		const key = `${t.id} ${t.endsAt}`;
		if (!isNudging(t) || nudged.has(key)) continue;
		nudged.add(key);
		// Not again after a refresh later on
		if (now - nudgeAt(t) > 60_000) continue;
		lastRing = now;
		beep();
	}
	const ringing = list.filter(t => {
		if (now < t.endsAt) return false;
		if (!ringingSince.has(t.id)) ringingSince.set(t.id, now);
		return now - ringingSince.get(t.id)! < RING_FOR_MS;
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
	try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full or blocked */ }
}

function load() {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Timer[];
		list = saved.filter(t => Date.now() - t.endsAt < KEEP_FINISHED_MS);
	} catch { list = []; }
}

export const timers = {
	get list() { return list; },
	get now() { return now; },
	find: (recipeId: string, stepId: string) => list.find(t => t.recipeId === recipeId && t.stepId === stepId),
	start(timer: Omit<Timer, 'id' | 'endsAt'>) {
		unlockAudio();
		const id = `${timer.recipeId}/${timer.stepId}`;
		if (list.some(t => t.id === id)) return;
		now = Date.now();
		const started = { ...timer, id, endsAt: now + timer.total * 1000 };
		list = [...list, started];
		save();
		void alertWhenDone(started, () => list.some(t => t.id === id && t.endsAt === started.endsAt));
	},
	stop(id: string) {
		if (list.some(t => t.id === id && t.endsAt > Date.now())) void cancelAlert(id);
		list = list.filter(t => t.id !== id);
		ringingSince.delete(id);
		save();
		tick();
	},
	/** Call once from the root layout. Returns the clean-up. */
	run() {
		load();
		tick();
		const interval = setInterval(tick, 500);
		const onStorage = (e: StorageEvent) => { if (e.key === KEY) load(); };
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

// The choice shown after tapping a running timer, so that none is stopped by accident
let asking = $state<{ id: string; go: () => void } | null>(null);

export const timerMenu = {
	get timer() { return asking && list.find(t => t.id === asking!.id); },
	open(timer: Timer, go: () => void) { asking = { id: timer.id, go }; },
	close() { asking = null; },
	go() { const go = asking?.go; asking = null; go?.(); },
	stop() { const id = asking?.id; asking = null; if (id) timers.stop(id); }
};

export function fmtCountdown(timer: Timer, at: number): string {
	const left = Math.max(0, Math.ceil((timer.endsAt - at) / 1000));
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
	}
};
