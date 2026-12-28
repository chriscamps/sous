import test from 'node:test';
import assert from 'node:assert/strict';
import { equipment, kitFor, labelOf, timersByItem, tracksOf, type Kit } from './kit.ts';

const kit: Kit = {
	items: [{ id: 'a', type: 'pan', name: 'chicken' }, { id: 'b', type: 'pan', name: 'filling' }, { id: 'o', type: 'oven', name: 'oven' }],
	uses: { boil: ['a'], fry: ['b'], bake: ['o', 'b'], bake2: ['o'] }
};
const pie = 'chicken-leek-and-parsley-pie';

test('no bar without a kit, or when the steps have changed', () => {
	assert.equal(kitFor({ id: 'other' }, []), null);
	assert.equal(kitFor({ id: 'constructor' }, []), null);
	assert.equal(kitFor(undefined, []), null);
	assert.equal(kitFor({ id: pie }, [{ id: 'fill-pan' }]), null);
});

test('every step in the hand-written kit uses items that exist', () => {
	const ids = ['fill-pan', 'add-flavourings', 'simmer-chicken', 'check-chicken', 'cool-chicken', 'strip-chicken', 'cook-leeks', 'heat-oven', 'add-flour', 'make-sauce', 'season-sauce', 'fill-dish', 'cover-pie', 'decorate-pie', 'glaze-pie', 'bake-hot', 'bake-lower'];
	const found = kitFor({ id: pie }, ids.map(id => ({ id })))!;
	const known = new Set(found.items.map(i => i.id));
	assert.ok(Object.values(found.uses).flat().every(id => known.has(id)));
	// Only a pan the step uses can change, except the dish once it is in the oven
	for (const [step, now] of Object.entries(found.holds!)) for (const id of Object.keys(now)) assert.ok(found.uses[step]?.includes(id), `${step} ${id}`);
});

test('names only where there are two of a kind', () => {
	assert.deepEqual(kit.items.map(i => labelOf(kit, i)), ['chicken', 'filling', '']);
});

test('equipment to get out is labelled, with a board only if something is chopped', () => {
	assert.deepEqual(equipment(kit, [{ id: 'chop', action: 'prep' }]).map(e => e.label), ['Board', 'Chicken pan', 'Filling pan', 'Oven']);
	assert.deepEqual(equipment(kit, [{ id: 'fry', action: 'prep' }]).map(e => e.type), ['pan', 'pan', 'oven']);
});

test('timers sit under their pan, the first to end showing', () => {
	const t = (stepId: string, endsAt: number, recipeId = 'r') => ({ recipeId, stepId, endsAt });
	const found = timersByItem(kit, 'r', [t('bake', 9), t('bake2', 5), t('fry', 3), t('boil', 1, 'another'), t('gone', 1)], 0);
	assert.deepEqual([...found].map(([id, x]) => [id, x.endsAt]), [['b', 3], ['o', 5]]);
});

test('tracks show what is in each pan at every step', () => {
	const [a, b] = tracksOf({ ...kit, holds: { boil: { a: 'chicken' }, fry: { b: 'leeks' }, bake: { b: '' } } }, [{ id: 'chop' }, { id: 'boil' }, { id: 'fry' }, { id: 'wait', waitingFor: 'boil' }, { id: 'bake' }, { id: 'bake2' }]);
	assert.deepEqual(a.cells, ['free', 'use', 'hold', 'use', 'hold', 'hold']);
	assert.deepEqual(a.holds, ['', 'chicken', 'chicken', 'chicken', 'chicken', 'chicken']);
	assert.deepEqual(b.cells, ['free', 'free', 'use', 'hold', 'use', 'free']);
	assert.deepEqual(b.holds, ['', '', 'leeks', 'leeks', 'leeks', '']);
});
