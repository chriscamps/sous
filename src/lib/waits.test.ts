import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDuring, cookingOrder, whileHeading } from './waits.ts';
import type { Step } from './recipes.ts';

const s = (id: string, more: Partial<Step> = {}): Step => ({ id, instructions: [`Do ${id}.`], ...more });
const ids = (steps: Step[]) => steps.map(x => x.id);

const pie = [
	s('simmer-chicken', { section: 'Chicken', goal: 'Simmer the chicken', timer: 3600, timerName: 'Chicken' }),
	s('check-chicken', { section: 'Chicken' }),
	s('cook-leeks', { section: 'Filling', timer: 600, timerName: 'Leeks' }),
	s('add-flour', { section: 'Filling' }),
	s('bake', { section: 'Bake', timer: 1200, timerName: 'Pie' })
];

test('the leeks cook while the chicken simmers', () => {
	const steps = cookingOrder('chicken-leek-and-parsley-pie', pie);
	assert.deepEqual(ids(steps), ['simmer-chicken', 'cook-leeks', 'check-chicken', 'add-flour', 'bake']);
	assert.equal(steps[1].section, 'Chicken');
	assert.equal(steps[1].instructions!.at(-1), 'After 10 minutes, take the pan off the heat.');
	assert.equal(steps[3].instructions![0], 'Put the pan back on a low heat.');
	assert.equal(whileHeading(steps[1], steps), 'While the chicken simmers');
	assert.equal(whileHeading(steps[2], steps), null);
	assert.deepEqual(steps.map(x => x.waitFor), [undefined, undefined, { id: 'simmer-chicken' }, undefined, undefined]);
	assert.equal(pie[2].section, 'Filling');
});

test('other recipes keep their order, and an unsure wait says nothing', () => {
	assert.deepEqual(cookingOrder('another-pie', pie), pie);
	const changed = pie.filter(x => x.id !== 'add-flour');
	assert.deepEqual(cookingOrder('chicken-leek-and-parsley-pie', changed), changed);
});

test('"wait for the timer" in an older recipe shows what is done during it', () => {
	const steps = cookingOrder('lamb', [
		s('roast', { timer: 2400, timerName: 'Lamb', goal: 'Start the roast', section: 'Lamb' }),
		s('oil', { section: 'Veg' }),
		s('add-veg', { section: 'Veg', instructions: ['Wait for the lamb timer to end.', 'Add them.'], timer: 3000, timerName: 'Vegetables' }),
		s('rest', { timer: 1200, timerName: 'Lamb', goal: 'Rest the lamb', section: 'Gravy' }),
		s('simmer', { timer: 300, timerName: 'Gravy', section: 'Gravy' }),
		s('carve', { instructions: ['Wait for the lamb timer to end.', 'Cut the lamb.'], section: 'Serve' })
	]);
	assert.deepEqual(steps.map(x => x.during), [undefined, 'roast', undefined, undefined, 'rest', undefined]);
	assert.equal(steps[1].section, 'Veg');
	assert.equal(whileHeading(steps[1], steps), 'While the lamb roasts');
	assert.equal(whileHeading(steps[4], steps), 'While the lamb rests');
	assert.deepEqual(steps.map(x => x.waitFor?.id), [undefined, undefined, 'roast', undefined, undefined, 'rest']);
	assert.deepEqual(steps[2].instructions, ['Add them.']);
});

test('rice starts part of the way through a wait', () => {
	const steps = cookingOrder('curry', [
		s('simmer', { timer: 2400, timerName: 'Lamb' }),
		s('yogurt'),
		s('rice', { instructions: ['Wait until the lamb timer shows 20 minutes.', 'Cook the rice.'] }),
		s('serve', { instructions: ['Wait for the lamb timer to end.', 'Serve.'] })
	]);
	assert.deepEqual(steps.map(x => x.waitFor), [undefined, undefined, { id: 'simmer', left: 1200 }, { id: 'simmer' }]);
	assert.deepEqual(steps.map(x => x.during), [undefined, 'simmer', 'simmer', undefined]);
	assert.deepEqual(steps[2].instructions, ['Cook the rice.']);
});

test('a wait straight after its own timer stays as written', () => {
	const own = [s('rest', { timer: 1200, timerName: 'Lamb' }), s('carve', { instructions: ['Wait for the lamb timer to end.', 'Carve.'] })];
	assert.deepEqual(cookingOrder('lamb', own), own);
});

test('an overlap from the importer has to add up', () => {
	const wait = s('wait', { timer: 1200 });
	const during = (steps: Step[]) => checkDuring(steps).map(x => x.during);
	assert.deepEqual(during([wait, s('a', { during: 'wait', timer: 600 }), s('b', { during: 'wait' }), s('c')]), [undefined, 'wait', 'wait', undefined]);
	assert.deepEqual(during([wait, s('a', { during: 'wait', timer: 900 }), s('b', { during: 'wait', timer: 600 })]), [undefined, 'wait', undefined]);
	assert.deepEqual(during([wait, s('gap'), s('a', { during: 'wait' })]), [undefined, undefined, undefined]);
	assert.deepEqual(during([s('a', { during: 'wait' }), wait, s('b', { during: 'nowhere' })]), [undefined, undefined, undefined]);
	assert.deepEqual(during([s('short', { timer: 120 }), s('a', { during: 'short' })]), [undefined, undefined]);
});

test('headings read well', () => {
	const say = (more: Partial<Step>) => whileHeading(s('x', { during: 'w' }), [s('w', { timer: 900, ...more })]);
	assert.equal(say({ timerName: 'Potatoes', goal: 'Boil the potatoes' }), 'While the potatoes boil');
	assert.equal(say({ timerName: 'Couscous', goal: 'Steam it' }), 'While the couscous steams');
	assert.equal(say({ timerName: 'Salmon', goal: 'Poach the salmon' }), 'While the salmon poaches');
	assert.equal(say({}), 'While you wait');
});
