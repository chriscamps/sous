import test from 'node:test';
import assert from 'node:assert/strict';
import { hideRepeatedAmounts } from './refs.ts';
import type { Recipe } from './recipes.ts';

test('amounts show when added, not when mentioned again', () => {
	const ref = (qty: string) => [{ ingredientId: 'chicken', name: 'Chicken', qty }];
	const r = hideRepeatedAmounts({
		ingredients: { standard: [{ id: 'chicken', name: 'Chicken', qty: '1.6kg', essential: true }] },
		steps: { standard: [
			{ id: '1', action: 'prep', instructions: ['Trim the {chicken}.'], refs: ref('1.6kg') },
			{ id: '2', action: 'cook', instructions: ['Roast the {chicken} until the {chicken} is done.'], refs: ref('1.6kg') },
			{ id: '3', action: 'serve', instructions: ['Carve the {chicken}.'], refs: ref('1.6kg') }
		] }
	} as unknown as Recipe);
	const [a, b, c] = r.steps!.standard;
	assert.equal(a.refs![0].qty, '1.6kg');
	assert.equal(b.refs![0].qty, '1.6kg');
	assert.match(b.instructions![0], /\{chicken\} until the \{chicken--again\}/);
	assert.deepEqual([b.refs![1].qty, b.refs![1].of], ['', 'chicken']);
	assert.equal(c.refs![0].qty, '');
});
