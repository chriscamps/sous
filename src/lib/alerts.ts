// Asks the server to alert this phone when a timer ends, in case it is locked by then.
// Everything here may be missing or refused; the in-page alarm works without it.
import type { Timer } from './timers.svelte';

/** The reminder partway is a second alert for the same timer. */
const NUDGE = '#nudge';
export const timerIdOf = (alertId: string) => alertId.replace(NUDGE, '');

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function toBytes(base64url: string) {
	const s = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(s, c => c.charCodeAt(0));
}

async function subscription(): Promise<PushSubscription | null> {
	const registration = await navigator.serviceWorker.ready;
	const { publicKey } = await (await fetch('/api/push')).json();
	const existing = await registration.pushManager.getSubscription();
	if (existing) {
		const key = new Uint8Array(existing.options.applicationServerKey ?? new ArrayBuffer(0));
		if (key.length && toBytes(publicKey).every((b, i) => b === key[i])) return existing;
		await existing.unsubscribe();
	}
	return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) });
}

/** Call straight from the tap that starts the timer, because browsers only ask then. */
export async function alertWhenDone(timer: Timer, stillRunning: () => boolean) {
	if (!supported() || Notification.permission === 'denied') return;
	try {
		if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') return;
		const phone = await subscription();
		if (!phone || !stillRunning()) return;
		const send = (id: string, title: string, at: number) => fetch('/api/push', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id, subscription: phone.toJSON(), title, url: timer.href, at })
		});
		await Promise.all([
			send(timer.id, `${timer.label}: done`, timer.endsAt),
			timer.nudge && send(timer.id + NUDGE, timer.nudge.text, timer.endsAt - (timer.total - timer.nudge.after) * 1000)
		]);
		if (!stillRunning()) await cancelAlert(timer.id);
	} catch (e) { console.warn('No alert for this timer when locked', e); }
}

export async function cancelAlert(id: string) {
	if (!supported() || Notification.permission !== 'granted') return;
	try {
		const phone = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
		if (!phone) return;
		await Promise.all([id, id + NUDGE].map(each =>
			fetch('/api/push', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: phone.endpoint, id: each }), keepalive: true })));
	} catch { /* it will alert anyway */ }
}

/** iPhones only allow alerts for sites added to the Home Screen. */
export const needsHomeScreen = () =>
	/iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches && !(navigator as { standalone?: boolean }).standalone;
