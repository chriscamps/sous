/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
// Shows timer alerts when Sous is closed or the phone is locked. It does not cache anything.
const sw = globalThis as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', () => void sw.skipWaiting());
sw.addEventListener('activate', e => e.waitUntil(sw.clients.claim()));

sw.addEventListener('push', event => {
	const { id, title, url } = event.data?.json() ?? {};
	event.waitUntil(sw.registration.showNotification(title ?? 'Timer finished', {
		body: 'Tap to open the step.', tag: id, icon: '/icon-192.png', requireInteraction: true, data: { id, url }
	}));
});

sw.addEventListener('notificationclick', event => {
	event.notification.close();
	const { id, url } = event.notification.data ?? {};
	event.waitUntil((async () => {
		const [open] = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
		if (!open) return void (await sw.clients.openWindow(url ?? '/'));
		await open.focus();
		open.postMessage({ openTimer: id });
	})());
});
