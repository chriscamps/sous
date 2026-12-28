import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.chdir(mkdtempSync(join(tmpdir(), 'sous-push-')));
const { cancel, set } = await import('./push.ts');

const endpoint = 'https://fcm.googleapis.com/fcm/send/test';
const timer = (id: string) => ({ id, subscription: { endpoint, keys: { p256dh: 'a', auth: 'b' } }, url: '/recipe/pie/cook' });
const later = (mins: number) => Date.now() + mins * 60_000;
const waiting = () => JSON.parse(readFileSync('data/push-jobs.json', 'utf8')).map((j: { id: string; title: string }) => `${j.id} ${j.title}`);

test('an extended timer replaces its alerts, and stopping it cancels them all', () => {
	assert.equal(set(timer('pie/bake'), [{ title: 'end', at: later(20) }, { title: 'turn', at: later(10) }]), null);
	assert.equal(set(timer('pie/bake-2'), [{ title: 'other', at: later(5) }]), null);
	assert.equal(set(timer('pie/bake'), [{ title: 'new end', at: later(25) }]), null);
	assert.deepEqual(waiting(), ['pie/bake-2 other', 'pie/bake new end']);
	set(timer('pie/bake'), [{ title: 'end', at: later(20) }, { title: 'turn', at: later(10) }]);
	cancel(endpoint, 'pie/bake');
	assert.deepEqual(waiting(), ['pie/bake-2 other']);
	cancel(endpoint, 'pie/bake-2');
	assert.deepEqual(waiting(), []);
});

test('refuses unknown services and times out of range', () => {
	assert.ok(set({ ...timer('x'), subscription: { endpoint: 'https://example.com/', keys: { p256dh: 'a', auth: 'b' } } }, [{ title: 'x', at: later(1) }]));
	assert.ok(set(timer('x'), [{ title: 'x', at: later(60 * 25) }]));
	assert.ok(set(timer('x'), []));
});
