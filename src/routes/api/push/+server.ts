import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { add, cancel, publicKey } from '../../../lib/server/push.js';

export const GET: RequestHandler = () => json({ publicKey: publicKey() });

export const POST: RequestHandler = async ({ request }) => {
	const b = await request.json().catch(() => null);
	if (typeof b?.subscription?.endpoint !== 'string') throw error(400, 'Missing phone details');
	const problem = add({
		id: String(b.id ?? '').slice(0, 200),
		subscription: { endpoint: b.subscription.endpoint, keys: { p256dh: String(b.subscription.keys?.p256dh ?? ''), auth: String(b.subscription.keys?.auth ?? '') } },
		title: String(b.title ?? 'Timer finished').slice(0, 100),
		url: String(b.url ?? '').slice(0, 500),
		at: Number(b.at)
	});
	if (problem) throw error(400, problem);
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ request }) => {
	const b = await request.json().catch(() => null);
	if (typeof b?.endpoint === 'string' && typeof b.id === 'string') cancel(b.endpoint, b.id);
	return json({ ok: true });
};
