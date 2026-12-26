import test from 'node:test';
import assert from 'node:assert/strict';
import { amountAndName, preparedAmount, scaleQty } from './scale.ts';

test('amounts read naturally in a step', () => {
	for (const [qty, name, m, want] of [
		['2', 'onion', 1, '2 onions'], ['1', 'onion', 1, '1 onion'], ['1', 'red onions', 1, '1 red onion'], ['1', 'limes', 1, '1 lime'], ['2', 'red chilli', 1, '2 red chillies'], ['1', 'red chillies', 1, '1 red chilli'], ['1', 'tomatoes', 1, '1 tomato'], ['4', 'lemon quarters', 1, '4 lemon quarters'], ['2 sticks', 'celery', 1, '2 sticks celery'],
		['to taste', 'salt', 1, 'salt'], ['to serve', 'basmati rice', 2, 'basmati rice'], ['', 'turkey', 1, 'turkey'],
		['200g', 'butter', 1, '200g butter'], ['2', 'tomatoes', 1, '2 tomatoes'], ['4 cloves', 'garlic', 1, '4 cloves garlic'],
		['2 × 400g tins', 'tomatoes', 1, '2 × 400g tins tomatoes'], ['2', 'red onions', 2, '4 red onions']
	] as const) assert.equal(amountAndName(qty, name, m), want);
});

test('scaling', () => {
	for (const [qty, m, want] of [
		['200g', 2, '400g'], ['400g can', 2, '2 × 400g cans'], ['300ml + 1 can', 2, '600ml + 2 cans'], ['4-6kg', 2, '8–12kg'],
		['1 tbsp', 0.25, '¾ tsp'], ['2 (about 300g)', 2, '4 (about 600g)'], ['3 (1 for meatballs, 2 for pasta)', 2, '6'],
		['thumb-sized piece', 2, '2 × thumb-sized piece'], ['half', 2, '1'], ['1 bunch', 2, '2 bunches'], ['2 bunches', 0.5, '1 bunch'],
		['to taste', 3, 'to taste'], ['600g', 2, '1¼kg'], ['1 (400g) tin', 1, '1 (400g) tin'], ['1.5kg', 2, '3kg'], ['3 tbsp', 3, '9 tbsp']
	] as const) assert.equal(scaleQty(qty, m).trim(), want, `${qty} × ${m}`);
});

test('prepared items say how much of the original to add', () => {
	for (const [qty, name, of, m, want] of [
		['2', 'chopped onions', 'onions', 1, '2 chopped onions'], ['1', 'chopped onions', 'onions', 1, '1 chopped onion'],
		['2', 'lemon quarters', 'unwaxed lemons', 1, 'lemon quarters (2 lemons)'], ['1', 'onion quarters', 'onions', 2, 'onion quarters (2 onions)'],
		['2 cloves', 'crushed garlic', 'garlic', 1, '2 cloves crushed garlic'], ['1', 'lime juice', 'limes', 1, 'lime juice (1 lime)'],
		['20g', 'thyme leaves', 'thyme', 1, 'thyme leaves'], ['2', 'carrot chunks', 'carrots', 1, 'carrot chunks (2 carrots)'], ['500g', 'carrot batons', 'carrots', 2, '1kg carrot batons'], ['', 'sauce', undefined, 1, 'sauce']
	] as const) assert.equal(preparedAmount(qty, name, of, m), want);
});
