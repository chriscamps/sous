import test from 'node:test';
import assert from 'node:assert/strict';
import { forServings } from './servings.ts';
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
	for (const [m, want] of [[0.75, '2'], [0.25, '1'], [0.5, '1'], [2, '4']] as const) {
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
	assert.equal(swap('½ tsp ground black pepper', 0.25), 'a pinch of ground black pepper');
});

test('steps, measured amounts and swaps follow the servings', () => {
	const r = forServings(pie, 0.5);
	assert.equal(r.steps!.standard[2].refs![0].qty, '1 large (about 2kg)');
	assert.deepEqual(r.steps!.standard[1].instructions, ['Chop finely.', 'Measure 1 rounded tbsp.', 'Cut into 1cm pieces.', 'Use a 2 litre dish.']);
	assert.deepEqual(r.ingredients!.standard.map(i => i.substitute), [undefined, undefined, 'the same amount of extra chicken stock', '½ tsp garlic powder', '1 × 400g tin tomatoes + ½ tsp sugar']);
	assert.equal(forServings(pie, 1), pie);
});
