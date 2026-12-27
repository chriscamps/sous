import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRecipeText } from './extract.ts';
import { freeId, normaliseRecipe, unusedIngredients } from './normalise.ts';

const page = (data: unknown, attrs = 'type="application/ld+json"') => `<html><script ${attrs}>${typeof data === 'string' ? data : JSON.stringify(data)}</script></html>`;
const base = { name: 'Pie', recipeIngredient: ['1 egg'], recipeInstructions: ['Boil the egg.'] };

test('finds the recipe however it is labelled', () => {
	for (const data of [
		{ '@type': 'Recipe', ...base },
		{ '@type': ['Recipe', 'NewsArticle'], ...base },
		{ '@type': 'http://schema.org/Recipe', ...base },
		{ '@graph': [{ '@type': 'WebPage' }, { '@type': 'Recipe', ...base }] },
		{ '@type': 'WebPage', mainEntity: { '@type': 'Recipe', ...base } }
	]) assert.match(extractRecipeText(page(data)) ?? '', /1\. Boil the egg\./);
	assert.ok(extractRecipeText(page({ '@type': 'Recipe', ...base }, 'type=application/ld+json class=x')));
	assert.ok(extractRecipeText(page('{"@type":"Recipe","name":"Pie","recipeIngredient":["1 egg"],"recipeInstructions":"Boil\nit."}')));
	assert.equal(extractRecipeText(page({ '@type': 'Article' })), null);
	assert.equal(extractRecipeText(page({ '@type': 'Recipe', name: 'Empty' })), null);
});

test('keeps sections, plain text and symbols', () => {
	const text = extractRecipeText(page({
		'@type': 'Recipe', ...base, name: 'Mac &amp;amp; cheese',
		recipeIngredient: ['&frac12; tsp salt', '<b>2</b> eggs'],
		recipeInstructions: [
			{ '@type': 'HowToSection', name: 'Sauce', itemListElement: [{ '@type': 'HowToStep', text: '<p>Melt the butter.</p><p>Add flour.</p>' }] },
			{ '@type': 'HowToSection', name: 'Bake', itemListElement: { '@type': 'HowToStep', name: 'Bake at 180&#176;C.' } }
		]
	}))!;
	assert.match(text, /Name: Mac & cheese/);
	assert.match(text, /- ½ tsp salt\n- 2 eggs/);
	assert.match(text, /Sauce:\n1\. Melt the butter\.\n2\. Add flour\.\nBake:\n3\. Bake at 180°C\./);
	assert.doesNotMatch(text, /undefined/);
});

test('slips in the conversion never reach the cook', () => {
	const r = normaliseRecipe({
		title: 'Crème Brûlée!', serves: '6 people', tags: ['Dessert'],
		ingredients: [{ id: 'egg', name: 'Eggs', qty: '4', essential: true }, { id: 'salt', name: 'Salt', qty: 'to taste', essential: true }],
		steps: { standard: [
			{ id: 'a', instructions: ['Beat the {egg} into the {mix-warm-cream}.'], timer: 0 },
			{ id: 'b', instructions: [] }
		] }
	});
	assert.equal(r.id, 'creme-brulee');
	assert.equal(r.serves, 6);
	assert.equal(r.steps!.standard.length, 1);
	assert.equal(r.steps!.standard[0].instructions![0], 'Beat the {egg} into the warm cream.');
	assert.equal(r.steps!.standard[0].refs![0].inline, 'eggs');
	assert.equal('timer' in r.steps!.standard[0], false);
	assert.deepEqual(unusedIngredients(r).map(i => i.id), ['salt']);
	assert.equal(freeId('pie', ['pie', 'pie-2']), 'pie-3');
});

test('a range rings at its shorter end, and odd tokens still name the food', () => {
	const r = normaliseRecipe({
		title: 'T', ingredients: [{ id: 'chicken', name: 'Chicken', qty: '1' }],
		steps: { standard: [
			{ id: 'a', instructions: ['Simmer the {inline-chicken} for 8-10 minutes.'], timer: 600 },
			{ id: 'b', instructions: ['Roast for 1 hour 20 minutes.'], timer: 4800 },
			{ id: 'c', instructions: ['Rest for 2 to 3 hours.'], timer: 9000 }
		] }
	});
	assert.deepEqual(r.steps!.standard.map(s => s.timer), [480, 4800, 7200]);
	const braces = normaliseRecipe({ title: 'T', ingredients: [], steps: { standard: [{ id: 'a', instructions: ['Boil the {{egg}} in {salt}ed water.'], refs: [{ ingredientId: 'egg', name: 'Egg', qty: '1' }, { ingredientId: 'salt', name: 'Salt', qty: '1 tsp' }] }] } });
	assert.equal(braces.steps!.standard[0].instructions![0], 'Boil the {egg} in salted water.');
	assert.equal(r.steps!.standard[0].instructions![0], 'Simmer the {chicken} for 8-10 minutes.');
});

test('an ingredient written as plain words still shows its amount', () => {
	const r = normaliseRecipe({
		title: 'T',
		ingredients: [{ id: 'bread-flour', name: 'strong bread flour', qty: '500g' }, { id: 'yeast', name: 'yeast', qty: '7g' }, { id: 'garlic', name: 'garlic cloves', qty: '4' }],
		steps: { standard: [
			{ id: 'a', instructions: ['Mix the flour and {yeast} on a floured surface.'], refs: [{ ingredientId: 'yeast', name: 'yeast', qty: '7g' }] },
			{ id: 'b', instructions: ['Crush 2 garlic cloves.'] }
		] }
	});
	const [a, b] = r.steps!.standard;
	assert.equal(a.instructions![0], 'Mix the {bread-flour} and {yeast} on a floured surface.');
	assert.equal(a.refs!.find(x => x.ingredientId === 'bread-flour')!.qty, '500g');
	assert.equal(b.instructions![0], 'Peel and crush 2 {garlic}.');
	assert.equal(b.refs![0].qty, '');
});

test('garlic and onions are always peeled, unless they roast in their skins', () => {
	const make = (qty: string, line: string, source = '') => normaliseRecipe({
		title: 'T', ingredients: [{ id: 'garlic', name: 'garlic cloves', qty }],
		steps: { standard: [{ id: 'a', instructions: [line], refs: [{ ingredientId: 'garlic', name: 'garlic cloves', qty }] }] }
	}, source).steps!.standard[0].instructions![0];
	assert.equal(make('2', 'Finely crush the {garlic}.'), 'Peel and finely crush the {garlic}.');
	assert.equal(make('2', 'Peel and crush the {garlic}.'), 'Peel and crush the {garlic}.');
	assert.equal(make('1 bulb', 'Halve the {garlic}.'), 'Halve the {garlic}.');
	assert.equal(make('2', 'Crush the {garlic}.', '2 unpeeled garlic cloves'), 'Crush the {garlic}.');
});

test('herbs say fresh or dried when the recipe gives it away', () => {
	const name = (qty: string, line: string, source = '') => normaliseRecipe({
		title: 'T', ingredients: [{ id: 'parsley', name: 'parsley', qty }],
		steps: { standard: [{ id: 'a', instructions: [line], refs: [{ ingredientId: 'parsley', name: 'parsley', qty }] }] }
	}, source).ingredients!.standard[0].name;
	assert.equal(name('2 tbsp', 'Wash the {parsley}.'), 'fresh parsley');
	assert.equal(name('1 tsp', 'Add the {parsley}.', '1 tsp dried parsley'), 'dried parsley');
	assert.equal(name('1 tsp', 'Add the {parsley}.'), 'parsley');
});
