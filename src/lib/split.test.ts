import test from 'node:test';
import assert from 'node:assert/strict';
import { splitLongSteps } from './split.ts';
import type { Recipe } from './recipes.ts';

const run = (steps: object[]) => splitLongSteps({ steps: { standard: steps } } as unknown as Recipe).steps!.standard;
const ref = (id: string, qty = '2', mix = false) => ({ ingredientId: id, name: id, qty, mix });

test('each ingredient is prepared in its own step', () => {
	const out = run([{ id: 'veg', action: 'prep', section: 'Prep',
		instructions: ['Peel and quarter the {onion}.', 'Peel the {carrot}. Cut into 5cm chunks.', 'Cut the {celery} into 5cm chunks.', 'Halve the {garlic} bulb.'],
		refs: ['onion', 'carrot', 'celery', 'garlic'].map(i => ref(i)) }]);
	assert.deepEqual(out.map(s => s.instructions), [['Peel and quarter the {onion}.'], ['Peel the {carrot}.', 'Cut into 5cm chunks.'], ['Cut the {celery} into 5cm chunks.'], ['Halve the {garlic} bulb.']]);
	assert.deepEqual(out.map(s => s.refs!.map(r => r.ingredientId)), [['onion'], ['carrot'], ['celery'], ['garlic']]);
	assert.equal(new Set(out.map(s => s.id)).size, 4);
	assert.ok(out.every(s => s.section === 'Prep'));
});

test('work on one ingredient, and mixing, stay together', () => {
	assert.equal(run([{ id: 'a', action: 'prep', instructions: ['Zest the {lemon}.', 'Cut the {lemon} into quarters.'], refs: [ref('lemon')] }]).length, 1);
	assert.equal(run([{ id: 'b', action: 'prep', instructions: ['Put the {butter} in a bowl.', 'Add the {mix-thyme}.', 'Mix well.'], refs: [ref('butter'), ref('mix-thyme', '', true)] }]).length, 1);
	assert.equal(run([{ id: 'c', action: 'cook', timer: 60, instructions: ['Add the {cumin}.', 'Add the {chilli}.', 'Fry for 1 minute.'], refs: [ref('cumin'), ref('chilli')] }]).length, 1);
});

test('one ingredient cut two ways is one step', () => {
	const onion = (id: string, how: string) => ({ id, action: 'prep', section: 'Prep', instructions: ['Peel the {onions}.', how], refs: [ref('onions', '1')] });
	const go = (total: string) => splitLongSteps({ ingredients: { standard: [{ id: 'onions', name: 'onions', qty: total }] }, steps: { standard: [onion('a', 'Cut into quarters.'), onion('b', 'Chop finely.')] } } as unknown as Recipe).steps!.standard;
	const [step, ...rest] = go('2');
	assert.equal(rest.length, 0);
	assert.deepEqual(step.instructions, ['Peel the {onions}.', 'Cut {onions--part1} into quarters.', 'Chop the other {onions--part2} finely.']);
	assert.deepEqual(step.refs!.map(r => [r.qty, r.of]), [['2', undefined], ['1', 'onions'], ['1', 'onions']]);
	assert.equal(go('3').length, 2);
	// Still one step when a recipe that was already joined is loaded again
	assert.equal(splitLongSteps({ steps: { standard: [step] } } as unknown as Recipe).steps!.standard.length, 1);
});

test('a step with rows stays whole, so its rows and amounts show once', () => {
	const rows = [{ left: '{chicken}', lines: ['put in a pot'] }, { left: 'Add', lines: ['{salt}', '{bay}'] }];
	const step = { id: 'fill', action: 'add', rows, instructions: ['Put the {chicken} in a pot.', 'Cover with water.', 'Add the {salt}.', 'Add the {bay}.', 'Stir well.'], refs: ['chicken', 'salt', 'bay'].map(i => ref(i)) };
	assert.deepEqual(run([step]), [step]);
	assert.equal(run([{ ...step, rows: undefined }]).length, 2);
	const prep = { id: 'veg', action: 'prep', rows, instructions: ['Peel the {onion}.', 'Peel the {carrot}.'], refs: [ref('onion'), ref('carrot')] };
	assert.deepEqual(run([prep]), [prep]);
	const halves = ['a', 'b'].map((id, i) => ({ id, action: 'prep', rows, instructions: ['Peel the {onions}.', ['Quarter.', 'Chop.'][i]], refs: [ref('onions', '1')] }));
	const totals = { ingredients: { standard: [{ id: 'onions', name: 'onions', qty: '2' }] }, steps: { standard: halves } } as unknown as Recipe;
	assert.deepEqual(splitLongSteps(totals).steps!.standard, halves);
});
