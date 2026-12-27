import test from 'node:test';
import assert from 'node:assert/strict';
import { forServings, jointChecks } from './servings.ts';
import { scaleQty } from './scale.ts';
import type { Recipe } from './recipes.ts';

const list = [
	{ id: 'chicken', name: 'chicken', qty: '1 large (about 2kg)', essential: true },
	{ id: 'onions', name: 'onions', qty: '2', essential: true },
	{ id: 'milk', name: 'milk', qty: '568ml', essential: true, substitute: 'the same amount of extra chicken stock' },
	{ id: 'garlic', name: 'garlic', qty: '4 cloves', essential: true, substitute: '1 tsp garlic powder' },
	{ id: 'tomatoes', name: 'tomatoes', qty: '1kg', essential: true, substitute: '2 × 400g tins tomatoes + 1 tsp sugar' }
];
const pie = {
	serves: 8,
	ingredients: { simple: list, standard: list, premium: list },
	steps: { standard: [
		{ instructions: ['Peel the {onions}.'], refs: [{ ingredientId: 'onions', name: 'onions', qty: '2' }] },
		{ instructions: ['Chop finely.', 'Measure 2 rounded tbsp.', 'Cut into 1cm pieces.', 'Use a 2 litre dish.'], refs: [] },
		{ instructions: ['Boil the {chicken} with the {mix-quarters}.'], refs: [{ ingredientId: 'chicken', name: 'chicken', qty: '1 large' }, { ingredientId: 'mix-quarters', name: 'onion quarters', qty: '1', mix: true, of: 'onions' }] },
		{ instructions: ['Fry the {mix-chopped}.'], refs: [{ ingredientId: 'mix-chopped', name: 'chopped onion', qty: '1', mix: true, of: 'onions' }] }
	] }
} as unknown as Recipe;

test('the onions peeled are the onions used', () => {
	for (const [m, want] of [[0.75, '2'], [0.625, '1'], [0.25, '1'], [0.5, '1'], [2, '4']] as const) {
		const r = forServings(pie, m);
		assert.equal(scaleQty(r.ingredients!.standard[1].qty, m, 'onions'), want);
		assert.equal(scaleQty(r.steps!.standard[0].refs![0].qty, m, 'onions'), want);
	}
});

test('cutting one ingredient two ways follows the servings', () => {
	const cut = (m: number) => forServings({ ...pie, steps: { standard: [
		{ instructions: ['Peel the {onions}.', 'Cut 1 into quarters, for the stock.', 'Finely chop the other, for the sauce.'], refs: [{ ingredientId: 'onions', name: 'onions', qty: '2' }] }
	] } } as unknown as Recipe, m).steps!.standard[0].instructions!.slice(1);
	assert.deepEqual(cut(0.75), ['Cut 1 into quarters, for the stock.', 'Finely chop the other, for the sauce.']);
	assert.deepEqual(cut(0.25), ['Cut half into quarters, for the stock.', 'Finely chop the other half, for the sauce.']);
	assert.deepEqual(cut(2), ['Cut 2 into quarters, for the stock.', 'Finely chop the rest, for the sauce.']);
});

test('swaps made of two things shrink together', () => {
	const swap = (substitute: string, m: number) => forServings({ ...pie, ingredients: { standard: [{ ...list[1], substitute }] } } as unknown as Recipe, m).ingredients!.standard[0].substitute;
	assert.equal(swap('1 bay leaf and ½ tsp dried thyme', 0.25), '1 bay leaf and a pinch of dried thyme');
	assert.equal(swap('6 shallots', 0.5), '3 shallots');
	assert.equal(swap('½ tsp ground cumin and ½ tsp ground turmeric', 0.25), 'a pinch of ground cumin and a pinch of ground turmeric');
	assert.equal(swap('½ tsp ground black pepper', 0.25), 'a pinch of ground black pepper');
});

test('steps, measured amounts and swaps follow the servings', () => {
	const r = forServings(pie, 0.5);
	assert.equal(r.steps!.standard[2].refs![0].qty, '1 large (about 2kg)');
	assert.deepEqual(r.steps!.standard[1].instructions, ['Chop finely.', 'Measure 1 rounded tbsp.', 'Cut into 1cm pieces.', 'Use a 2 litre dish.']);
	assert.deepEqual(r.ingredients!.standard.map(i => i.substitute), [undefined, undefined, 'the same amount of extra chicken stock', '½ tsp garlic powder', '1 × 400g tin tomatoes + ½ tsp sugar']);
	assert.equal(forServings(pie, 1), pie);
});

test('a joint that shrinks a lot says when to start checking', () => {
	const ref = (id: string) => [{ ingredientId: id, name: id, qty: '' }];
	const lamb = [{ id: 'lamb', name: 'leg of lamb', qty: '1 large (about 2kg)', essential: true }];
	const roast = [
		{ instructions: ['Put the {lamb} in a tin.'], refs: ref('lamb') },
		{ instructions: ['Roast for 40 minutes.'], refs: [], timer: 2400, note: 'The tin is hot.' },
		{ instructions: ['Add the {potatoes}.', 'Roast for 50 minutes.'], refs: ref('potatoes'), timer: 3000 },
		{ instructions: ['Rest the {lamb} for 20 minutes.'], refs: ref('lamb'), timer: 1200 },
		{ instructions: ['Roast for 60 minutes.'], refs: [], timer: 3600 }
	] as unknown as Parameters<typeof jointChecks>[1];
	const after = (m: number, name = lamb[0].name) => jointChecks([{ ...lamb[0], name }], roast, m).map(c => [c.step, c.text]);
	assert.deepEqual(after(1 / 3), [[1, 'Start checking the leg of lamb after 30 minutes.']]);
	assert.deepEqual(after(2 / 3), [[2, 'Start checking the leg of lamb after 20 minutes.']]);
	assert.deepEqual(after(0.75), []);
	assert.deepEqual(after(2), []);
	assert.deepEqual(after(1 / 3, 'lamb shoulder, diced'), []);
	const steps = forServings({ ingredients: { standard: lamb }, steps: { standard: roast } } as unknown as Recipe, 1 / 3).steps!.standard;
	assert.deepEqual(steps[1].instructions, ['Roast for 40 minutes.']);
	assert.equal(steps[1].note, 'The tin is hot.');
	assert.deepEqual(steps.map(x => x.timer), [undefined, 2400, 3000, 1200, 3600]);
	assert.deepEqual(steps.map(x => x.nudge), [undefined, { after: 1800, text: 'Check the leg of lamb' }, undefined, undefined, undefined]);

	const boil = [{ instructions: ['Simmer the {chicken} for 1 hour.'], refs: ref('chicken'), timer: 3600 }] as unknown as typeof roast;
	assert.equal(jointChecks([list[0]], boil, 0.25)[0].text, 'Start checking the chicken pieces after 20 minutes. Keep cooking until the juices run clear.');
	assert.equal(jointChecks([list[0]], boil, 0.625)[0].text, 'Start checking the chicken after 35 minutes. Keep cooking until the juices run clear.');
	assert.deepEqual(jointChecks([{ ...list[0], name: 'chicken breasts', qty: '1.2kg' }], boil, 0.25), []);
});
