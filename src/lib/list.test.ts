import test from 'node:test';
import assert from 'node:assert/strict';
import { itemLayout, listLayout, listRow, stepBlocks } from './list.ts';

const ref = (name: string, qty = '1', extra = {}) => ({ type: 'ref' as const, ref: { ingredientId: name, name, qty, ...extra } });
const t = (value: string) => ({ type: 'text' as const, value });
const say = (list: { type: string; value?: string; ref?: { name: string } }[]) => list.map(x => x.value ?? `[${x.ref!.name}]`).join('');
const items = (...names: string[]) => names.flatMap((n, i) => [ref(n), ...(i < names.length - 2 ? [t(', ')] : i === names.length - 2 ? [t(' and ')] : [])]);
const layout = (...tokens: Parameters<typeof listLayout>[0]) => { const l = listLayout(tokens); return l && [say(l.before), l.rows.length, say(l.after)]; };

test('long runs become a list', () => {
	assert.deepEqual(layout(t('Add '), ...items('a', 'b', 'c', 'd', 'e'), t('.')), ['Add:', 5, '']);
	assert.deepEqual(layout(t('Put the '), ...items('a', 'b', 'c', 'd'), t(' inside the '), ref('turkey'), t('.')), ['Put inside the [turkey]:', 4, '']);
	assert.deepEqual(layout(t('Stir in '), ...items('a', 'b', 'c', 'd'), t(' and cook until fragrant.')), ['Stir in:', 4, 'Cook until fragrant.']);
	assert.deepEqual(layout(t('In a bowl, mix the '), ...items('a', 'b', 'c', 'd'), t(' together.')), ['In a bowl, mix:', 4, '']);
	assert.deepEqual(layout(t('In a bowl, beat the '), ...items('a', 'b', 'c', 'd'), t(' together until smooth.')), ['In a bowl, beat:', 4, 'Beat until smooth.']);
	assert.deepEqual(layout(t('Stir in the '), ...items('a', 'b'), t('.')), ['Stir in:', 2, '']);
	assert.deepEqual(layout(t('Take the '), ...items('a', 'b'), t(' out of the fridge.')), ['Take out of the fridge:', 2, '']);
	assert.deepEqual(layout(t('Toss the '), ref('carrots'), t(' with '), ...items('a', 'b', 'c'), t(' in a tin.')), ['Toss the [carrots] in a tin with:', 3, '']);
	assert.deepEqual(layout(t('Season with '), ...items('a', 'b'), t('.')), ['Season with:', 2, '']);
	assert.deepEqual(layout(t('Mix the '), ...items('a', 'b'), t(' well.')), ['Mix well:', 2, '']);
	assert.equal(layout(t('Peel the '), ref('a'), t('.')), null);
	assert.equal(layout(t('Check the '), ...items('a', 'b'), t(' are hot.')), null);
	const again = (n: string) => ref(n, '', { inline: n });
	assert.equal(layout(t('Cover the '), again('a'), t(' and '), again('b'), t(' with foil.')), null);
});

test('rows never say the same word twice', () => {
	const row = (name: string, qty: string, of?: string, m = 1) => { const r = listRow({ name, qty, mix: !!of }, of, m); return `${r.amount}|${r.name}`; };
	assert.equal(row('lemon quarters', '2', 'unwaxed lemons'), '2|lemons, in quarters');
	assert.equal(row('onion quarters', '1', 'onions'), '1|onion, in quarters');
	assert.equal(row('celery chunks', '2 sticks', 'celery'), '2 sticks|celery, in chunks');
	assert.equal(row('celery chunks', '2 sticks', 'celery sticks'), '2 sticks|celery, in chunks');
	assert.equal(row('lemon zest', '2', 'lemons'), '2|lemons, zest only');
	assert.equal(row('thyme stalks', '20g', 'thyme'), 'all|thyme stalks');
	assert.equal(row('chopped onions', '2', 'onions', 2), '4|chopped onions');
	assert.equal(row('ground coriander', '1 tbsp'), '1 tbsp|ground coriander');
	assert.equal(row('cinnamon stick', '1'), '1|cinnamon stick');
	assert.equal(row('chopped tomatoes', '400g can', undefined, 2), '2 × 400g cans|chopped tomatoes');
	assert.equal(row('salt', 'to taste'), 'to taste|salt');
	assert.equal(row('black pepper', ''), 'to taste|black pepper');
	assert.equal(row('garlic cloves', '2'), '2|garlic cloves');
	assert.equal(row('crushed garlic', '2 cloves', 'garlic'), '2 cloves|crushed garlic');
});

test('two lists with the same action join up', () => {
	const blocks = stepBlocks([[t('Add the '), ...items('a', 'b'), t('.')], [t('Add the '), ...items('c', 'd'), t('.')], [t('Stir.')]]);
	assert.deepEqual(blocks.map(b => (b.rows ? b.rows.length : say(b.tokens))), [4, 'Stir.']);
	assert.equal(stepBlocks([[t('Add '), ...items('a', 'b'), t('.')], [t('Season with '), ...items('c', 'd'), t('.')]]).length, 2);
});

test('several actions on one ingredient put the ingredient first', () => {
	const go = (...s: Parameters<typeof itemLayout>[0]) => { const l = itemLayout(s); return l && [l.item.name, ...l.actions.map(say)]; };
	const again = (n: string) => ref(n, '', { inline: n });
	assert.deepEqual(go([t('Trim the '), ref('leeks', '4'), t('.')], [t('Wash well.')], [t('Cut into 1cm pieces.')]), ['leeks', 'trim', 'wash well', 'cut into 1cm pieces']);
	assert.deepEqual(go([t('Peel the '), ref('carrots'), t(' and cut into 5cm chunks.')]), ['carrots', 'peel', 'cut into 5cm chunks']);
	assert.deepEqual(go([t('Drain the '), again('potatoes'), t('.')], [t('Leave the '), again('potatoes'), t(' to dry.')]), ['potatoes', 'drain', 'leave to dry']);
	assert.deepEqual(go([t('Put the '), ref('chicken'), t(' in a large pan.')], [t('Cover with water.')]), ['chicken', 'put in a large pan', 'cover with water']);
	// not all about one ingredient, or only one thing to do
	assert.equal(go([t('Peel the '), ref('onion'), t('.')]), null);
	assert.equal(go([t('Melt the '), ref('butter'), t('.')], [t('Add the '), ref('leeks'), t('.')]), null);
	assert.equal(go([t('Pull all the meat off the '), again('chicken'), t(' bones.')], [t('Put the meat in a dish.')]), null);
	assert.equal(go([t('Cut off the '), again('turkey'), t(' wingtips.')], [t('Keep them.')]), null);
	assert.equal(go([t('Turn off the heat.')], [t('Leave the '), again('chicken'), t(' to cool.')]), null);
});
