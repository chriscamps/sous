import webpush from 'web-push';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

// Sends "timer finished" alerts to phones that are locked or showing another app.
// Waiting alerts are kept on disk, so a restart or deploy does not lose them.

export interface PushJob {
	id: string; // timer id, then # and a number for its reminders
	subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
	title: string;
	url: string;
	at: number;
}

const DIR = resolve(process.cwd(), 'data');
const KEYS = resolve(DIR, 'push-keys.json');
const JOBS = resolve(DIR, 'push-jobs.json');
const MAX_AHEAD_MS = 24 * 60 * 60 * 1000;
const MAX_LATE_MS = 10 * 60 * 1000;
const MAX_JOBS = 1000;
const MAX_JOBS_PER_PHONE = 60;

// Only the browsers' own delivery services, so this can't be used to call other addresses
const SERVICES = /^(fcm\.googleapis\.com|web\.push\.apple\.com|[\w-]+\.push\.apple\.com|[\w.-]+\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com)$/;

function readJson<T>(file: string, fallback: T): T {
	try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file: string, value: unknown) {
	mkdirSync(DIR, { recursive: true });
	writeFileSync(file, JSON.stringify(value));
}

let keys: { publicKey: string; privateKey: string } | null = null;
function getKeys() {
	keys ??= readJson<typeof keys>(KEYS, null);
	if (!keys) {
		keys = webpush.generateVAPIDKeys();
		writeJson(KEYS, keys);
	}
	return keys;
}
export const publicKey = () => getKeys().publicKey;

let jobs: PushJob[] | null = null;
const timeouts = new Map<string, ReturnType<typeof setTimeout>>();
const keyOf = (j: { id: string; subscription: { endpoint: string } }) => `${j.subscription.endpoint} ${j.id}`;

function getJobs() {
	if (!jobs) {
		jobs = readJson<PushJob[]>(JOBS, []).filter(j => Date.now() - j.at < MAX_LATE_MS);
		jobs.forEach(schedule);
	}
	return jobs;
}

function schedule(job: PushJob) {
	timeouts.set(keyOf(job), setTimeout(() => void send(job), Math.max(0, job.at - Date.now())));
}

async function send(job: PushJob) {
	cancel(job.subscription.endpoint, job.id);
	try {
		await webpush.sendNotification(job.subscription, JSON.stringify({ id: job.id, title: job.title, url: job.url }), {
			vapidDetails: { subject: 'https://sous-test.up.railway.app', ...getKeys() },
			TTL: 600,
			urgency: 'high',
			timeout: 10_000
		});
	} catch (e) {
		console.error('Timer alert not delivered', (e as { statusCode?: number }).statusCode ?? e);
	}
}

/** Replaces everything waiting for this timer, so an extended one never rings at its old time. */
export function set(timer: Pick<PushJob, 'id' | 'subscription' | 'url'>, alerts: { title: string; at: number }[]): string | null {
	const { endpoint, keys: phone } = timer.subscription;
	let host = '';
	try { const u = new URL(endpoint); if (u.protocol === 'https:') host = u.hostname; } catch { /* rejected below */ }
	if (!SERVICES.test(host) || !phone?.p256dh || !phone?.auth) return 'Unknown alert service';
	if (!alerts.length || !alerts.every(a => a.at > Date.now() - 1000 && a.at < Date.now() + MAX_AHEAD_MS)) return 'Time out of range';
	if (!/^\/recipe\//.test(timer.url)) return 'Bad address';
	cancel(endpoint, timer.id);
	const all = getJobs();
	if (all.length + alerts.length > MAX_JOBS || all.filter(j => j.subscription.endpoint === endpoint).length + alerts.length > MAX_JOBS_PER_PHONE) return 'Too many timers';
	alerts.forEach((a, i) => {
		const job = { ...timer, ...a, id: i ? `${timer.id}#${i}` : timer.id };
		all.push(job);
		schedule(job);
	});
	writeJson(JOBS, all);
	return null;
}

/** Also cancels the timer's reminders. */
export function cancel(endpoint: string, id: string) {
	const key = keyOf({ id, subscription: { endpoint } });
	const before = getJobs();
	jobs = before.filter(j => {
		const own = keyOf(j);
		if (own !== key && !own.startsWith(`${key}#`)) return true;
		clearTimeout(timeouts.get(own));
		timeouts.delete(own);
		return false;
	});
	if (jobs.length !== before.length) writeJson(JOBS, jobs);
}

/** Picks up alerts that were waiting when the server stopped. */
export const resume = () => void getJobs();
