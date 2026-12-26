import test from 'node:test';
import assert from 'node:assert/strict';
import { listLayout, listRow } from './list.ts';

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
	assert.equal(layout(t('Add '), ...items('a', 'b', 'c'), t('.')), null);
	assert.equal(layout(t('Put '), ref('a'), t(' and '), ref('b'), t(' in a pan with '), ref('c'), t(' and '), ref('d')), null);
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
	assert.equal(row('garlic cloves', '2'), '2|garlic cloves');
	assert.equal(row('crushed garlic', '2 cloves', 'garlic'), '2 cloves|crushed garlic');
});
