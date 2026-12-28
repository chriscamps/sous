// Asks the server to alert this phone when a timer ends, in case it is locked by then.
// Everything here may be missing or refused; the in-page alarm works without it.
import { alertsFor, type Timer } from './times';

/** Reminders are extra alerts for the same timer, numbered after a #. */
export const timerIdOf = (alertId: string) => alertId.replace(/#.*$/, '');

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
export async function askForAlerts(): Promise<boolean> {
	if (!supported() || Notification.permission === 'denied') return false;
	try { return Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted'; } catch { return false; }
}

const send = (method: 'POST' | 'DELETE', body: unknown) =>
	fetch('/api/push', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });

const queues = new Map<string, Promise<void>>();

/** Makes the waiting alerts match the timer as it is now: started, extended, stopped or finished.
    One at a time for each timer, so a slow request cannot undo a later one. */
export function syncAlerts(id: string, current: () => Timer | undefined, allowed?: Promise<boolean>): Promise<void> {
	const next = (queues.get(id) ?? Promise.resolve()).then(async () => {
		if (!supported() || !(await (allowed ?? Notification.permission === 'granted'))) return;
		try {
			const registration = await navigator.serviceWorker.ready;
			for (const shown of (await registration.getNotifications?.({ tag: id })) ?? []) shown.close();
			const timer = current();
			if (timer && timer.endsAt > Date.now()) {
				const phone = await subscription();
				if (phone) await send('POST', { id, subscription: phone.toJSON(), url: timer.href, alerts: alertsFor(timer, Date.now()) });
			} else {
				const phone = await registration.pushManager.getSubscription();
				if (phone) await send('DELETE', { endpoint: phone.endpoint, id });
			}
		} catch (e) { console.warn('Alerts for this timer may be wrong when locked', e); }
	});
	queues.set(id, next);
	return next;
}

/** iPhones only allow alerts for sites added to the Home Screen. */
export const needsHomeScreen = () =>
	/iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches && !(navigator as { standalone?: boolean }).standalone;
