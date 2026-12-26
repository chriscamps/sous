import webpush from 'web-push';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

// Sends "timer finished" alerts to phones that are locked or showing another app.
// Waiting alerts are kept on disk, so a restart or deploy does not lose them.

export interface PushJob {
	id: string; // timer id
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
const MAX_JOBS_PER_PHONE = 20;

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

export function add(job: PushJob): string | null {
	let host = '';
	try { const u = new URL(job.subscription.endpoint); if (u.protocol === 'https:') host = u.hostname; } catch { /* rejected below */ }
	if (!SERVICES.test(host) || !job.subscription.keys?.p256dh || !job.subscription.keys?.auth) return 'Unknown alert service';
	if (!(job.at > Date.now() - 1000 && job.at < Date.now() + MAX_AHEAD_MS)) return 'Time out of range';
	if (!/^\/recipe\//.test(job.url)) return 'Bad address';
	cancel(job.subscription.endpoint, job.id);
	const all = getJobs();
	if (all.length >= MAX_JOBS || all.filter(j => j.subscription.endpoint === job.subscription.endpoint).length >= MAX_JOBS_PER_PHONE) return 'Too many timers';
	all.push(job);
	schedule(job);
	writeJson(JOBS, all);
	return null;
}

export function cancel(endpoint: string, id: string) {
	const key = keyOf({ id, subscription: { endpoint } });
	clearTimeout(timeouts.get(key));
	timeouts.delete(key);
	const before = getJobs();
	jobs = before.filter(j => keyOf(j) !== key);
	if (jobs.length !== before.length) writeJson(JOBS, jobs);
}

/** Picks up alerts that were waiting when the server stopped. */
export const resume = () => void getJobs();
