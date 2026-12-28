import test from 'node:test';
import assert from 'node:assert/strict';
import { alertsFor, begin, dealtWith, due, extend, findTimer, isFresh, mattersMost, moreFor, readSaved, startOf, statesTime, tidyTimer, withCue, type NewTimer } from './times.ts';

test('timers are round numbers', () => {
	assert.deepEqual([1050, 750, 1200, 720, 90, 60].map(tidyTimer), [900, 600, 1200, 720, 90, 60]);
});

test('knows when a step already gives its time', () => {
	for (const s of ['Cook for 10 minutes.', 'Rest 15min.', 'Leave for an hour.', 'Fry for 30 seconds.']) assert.ok(statesTime(s), s);
	for (const s of ['Cook until soft and golden.', 'Add the minced beef.', 'Heat a second pan.']) assert.ok(!statesTime(s), s);
});

const T0 = 1_800_000_000_000;
const min = 60;
const at = (secs: number) => T0 + secs * 1000;
const make = (over: Partial<NewTimer> = {}): NewTimer => ({ recipeId: 'pie', stepId: 'bake', timerId: 'bake-1', label: 'Pie', total: 20 * min, href: '/recipe/pie/cook', ...over });
const run = (over: Partial<NewTimer> = {}) => begin([], make(over), T0)!.started;

test('a step holds two timers, and the second waits for the first', () => {
	const one = begin([], make(), T0)!;
	const second = make({ timerId: 'bake-2' });
	assert.equal(begin(one.list, second, at(5 * min), 'bake-1'), null);
	const two = begin(one.list, second, at(20 * min), 'bake-1')!;
	assert.deepEqual(two.list.map(t => t.timerId), ['bake-2']);
	assert.deepEqual(two.cleared.map(t => t.timerId), ['bake-1']);
	assert.ok(begin([], second, T0, 'bake-1'), 'starts if the first was never used');
});

test('two timers in one step that do not depend on each other can both run', () => {
	const both = begin(begin([], make(), T0)!.list, make({ timerId: 'peas' }), T0)!;
	assert.equal(both.list.length, 2);
	assert.equal(findTimer(both.list, 'pie', 'bake', 'peas')?.timerId, 'peas');
	assert.equal(findTimer(both.list, 'pie', 'another-step', 'peas')?.timerId, 'peas');
});

test('a running timer does not start twice, a finished one starts again', () => {
	const { list } = begin([], make(), T0)!;
	assert.equal(begin(list, make(), at(min)), null);
	assert.equal(begin(list, make(), at(21 * min))!.list.length, 1);
});

test('time added while running moves the end, not the start', () => {
	const t = extend(run(), 5 * min, at(10 * min));
	assert.equal(t.endsAt, at(25 * min));
	assert.equal(startOf(t), T0);
});

test('time added after the end counts from now and keeps old jobs quiet', () => {
	const t = extend(run({ reminders: [{ every: 5 * min, text: 'Stir' }] }), 5 * min, at(22 * min));
	assert.equal(t.endsAt, at(27 * min));
	assert.equal(due(t, at(22 * min)), null);
	assert.equal(due(t, at(25 * min))?.text, 'Stir');
});

test('the default time to add suits the timer', () => {
	assert.deepEqual([60, 480, 1200, 9900].map(total => moreFor({ total })), [30, 120, 300, 600]);
	assert.equal(moreFor({ total: 1200, more: 90 }), 90);
});

test('a choice of time sets the timer, its reminders and its alerts', () => {
	const t = run({ total: 210 * min, reminders: [{ every: 60 * min, text: 'Spoon over the juices' }] });
	assert.equal(t.endsAt, at(210 * min));
	assert.deepEqual(alertsFor(t, T0).map(a => (a.at - T0) / 60000), [210, 60, 120, 180]);
});

test('a repeating reminder comes back, counts once if missed, and stops near the end', () => {
	let t = run({ total: 60 * min, reminders: [{ every: 20 * min, text: 'Turn' }] });
	assert.equal(due(t, at(19 * min)), null);
	const first = due(t, at(20 * min))!;
	t = dealtWith(t, first);
	assert.equal(due(t, at(30 * min)), null);
	assert.equal(due(t, at(41 * min))?.at, at(40 * min));
	assert.equal(due(dealtWith(t, due(t, at(41 * min))!), at(59.9 * min)), null);
	assert.equal(alertsFor(t, at(21 * min)).length, 2);
});

test('two reminders due together are shown one after the other', () => {
	const t = run({ reminders: [{ after: 5 * min, text: 'Stir' }, { after: 6 * min, text: 'Turn' }] });
	const first = due(t, at(7 * min))!;
	assert.equal(first.text, 'Stir');
	assert.equal(due(dealtWith(t, first), at(7 * min))?.text, 'Turn');
});

test('finishing early: the rice starts 20 minutes before the lamb is done', () => {
	let t = withCue(run({ total: 30 * min, label: 'Lamb' }), { left: 20 * min, text: 'Start the rice now' });
	assert.equal(withCue(t, { left: 20 * min, text: 'Start the rice now' }), t);
	assert.equal(due(t, at(9 * min)), null);
	assert.equal(due(t, at(10 * min))?.text, 'Start the rice now');
	assert.ok(alertsFor(t, T0).some(a => a.title === 'Lamb: Start the rice now' && a.at === at(10 * min)));
	assert.equal(due(extend(t, 5 * min, at(5 * min)), at(12 * min)), null, 'moves with the end');
	t = dealtWith(t, due(t, at(10 * min))!);
	assert.equal(due(extend(t, 10 * min, at(11 * min)), at(25 * min)), null, 'only said once');
});

test('the end says what to do, or which food it is', () => {
	assert.equal(alertsFor(run(), T0)[0].title, "Pie: time's up");
	assert.equal(alertsFor(withCue(run({ label: 'Chicken' }), { left: 0, text: 'Check the chicken' }), T0)[0].title, 'Check the chicken');
});

test('a pan shows a running timer before an old finished one', () => {
	const t = [5, 30, 10, 2].map(m => ({ endsAt: at(m * min) }));
	assert.deepEqual(t.sort(mattersMost(at(7 * min))).map(x => (x.endsAt - T0) / 60000), [10, 30, 5, 2]);
});

test('stopping straight after starting is a mistake, later it is done', () => {
	assert.ok(isFresh(run(), at(30)));
	assert.ok(!isFresh(run(), at(90)));
	assert.ok(!isFresh(run({ total: 60 }), at(30)));
	assert.ok(!isFresh(extend(run({ total: 10 }), 300, at(11)), at(12)), 'time added after the end');
});

test('timers saved by the version before still load and work', () => {
	const old = { id: 'pie/simmer', recipeId: 'pie', stepId: 'simmer', label: 'Chicken', endsAt: at(60 * min), total: 60 * min, nudge: { after: 45 * min, text: 'Check the chicken', sign: 'clear juices' }, href: '/recipe/pie/cook' };
	const [t] = readSaved(JSON.stringify([old, null, { id: 'x' }, { ...old, endsAt: at(-999999) }]), T0, 6 * 3600_000);
	assert.deepEqual(t, old);
	assert.equal(findTimer([t], 'pie', 'simmer', 'chicken'), t);
	assert.equal(due(t, at(46 * min))?.text, 'Check the chicken');
	assert.equal(extend(t, 300, at(50 * min)).endsAt, at(65 * min));
	for (const bad of [null, '', '{', '{}', 'null', '3']) assert.deepEqual(readSaved(bad, T0, 1), []);
});
