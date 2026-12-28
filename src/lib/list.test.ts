import test from 'node:test';
import assert from 'node:assert/strict';
import { listLayout, listRow, stepGroups } from './list.ts';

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

const again = (n: string) => ref(n, '', { inline: n });
const groups = (...s: Parameters<typeof stepGroups>[0]) => stepGroups(s, r => r.name).flatMap<string | string[]>(g =>
	g.kind === 'plain' ? g.lines.map(say) : [[g.kind === 'action' ? say(g.heading) : g.food?.name ?? g.title, ...g.rows.map(r => say([r])), ...g.lines.map(say)]]);
const more = [t('Wash well.')];

test('a heading holds together two or more lines', () => {
	assert.deepEqual(groups([t('Trim the '), ref('leeks', '4'), t('.')], [t('Wash well.')], [t('Cut into 1cm pieces.')]), [['leeks', 'trim', 'wash well', 'cut into 1cm pieces']]);
	assert.deepEqual(groups([t('Peel and finely chop the '), ref('onion'), t('.')]), [['onion', 'peel', 'finely chop']]);
	assert.deepEqual(groups([t('Pull all the meat off the '), again('chicken'), t(' bones.')], [t('Put the meat in a dish.')]), [['chicken', 'pull all the meat off the bones', 'put the meat in a dish']]);
	assert.deepEqual(groups([t('Bring to the boil.')], [t('Cover with a lid.')]), [['Pan', 'bring to the boil', 'cover with a lid']]);
	assert.deepEqual(groups([t('Take the tin out of the oven.')], [t('Close the tin.')]), [['Tin', 'take out of the oven', 'close']]);
	assert.deepEqual(groups([t('Pour the sauce over the '), again('chicken'), t('.')], [t('Mix well.')]), [['Sauce', 'pour over the [chicken]', 'mix well']]);
	assert.deepEqual(groups([t('Add the '), ...items('a', 'b'), t('.')], [t('Add the '), ...items('c', 'd'), t('.')]), [['Add:', '[a]', '[b]', '[c]', '[d]']]);
});

test('a single instruction stays a plain sentence', () => {
	assert.deepEqual(groups([t('Heat the oven to 220°C.')]), ['Heat the oven to 220°C.']);
	assert.deepEqual(groups([t('Check the onion is soft.')], [t('Stir in the '), ...items('a', 'b'), t('.')], [t('Cook for 1 min.')]), ['Check the onion is soft.', ['Stir in:', '[a]', '[b]'], 'Cook for 1 min.']);
	assert.deepEqual(groups([t('Add '), ...items('a', 'b'), t('.')], [t('Stir in the '), ref('parsley'), t('.')]), [['Add:', '[a]', '[b]'], 'Stir in the [parsley].']);
	assert.deepEqual(groups([t('Add '), ...items('a', 'b'), t('.')], [t('Stir.')], [t('Cook for 1 min.')]), [['Add:', '[a]', '[b]'], 'Stir.', 'Cook for 1 min.']);
	assert.deepEqual(groups([t('Put '), ...items('a', 'b'), t(' in a food processor.')], [t('Add '), ref('water'), t('.')], [t('Blitz until smooth.')]), [['Put in a food processor:', '[a]', '[b]'], 'Add [water].', 'Blitz until smooth.']);
	assert.deepEqual(groups([t('Do a little dance.')], [t('Do it again.')]), ['Do a little dance.', 'Do it again.']);
	assert.deepEqual(groups([t('Turn off the heat.')], [t('Leave the '), ref('chicken'), t(' to cool.')]), ['Turn off the heat.', 'Leave the [chicken] to cool.']);
});

test('a pan named after a list stays with its verb', () => {
	assert.deepEqual(groups([t('Heat the '), ...items('oil', 'butter'), t(' in a large casserole, then add the '), ...items('onions', 'salt'), t('.')], [t('Cook until soft.')]),
		[['Heat in a large casserole:', '[oil]', '[butter]'], ['Add:', '[onions]', '[salt]'], 'Cook until soft.']);
	assert.deepEqual(groups([t('Heat the '), ...items('oil', 'butter'), t(' in a pan and cook until foaming.')]), [['Heat in a pan:', '[oil]', '[butter]'], 'Cook until foaming.']);
});

test('a lone "add" is not a bullet', () => {
	assert.deepEqual(groups([t('Add the '), ref('garlic'), t(' and cook for 1 min.')]), ['Add the [garlic] and cook for 1 min.']);
	assert.deepEqual(groups([t('Add the '), ref('tomatoes'), t('.')], [t('Crush them.')]), ['Add the [tomatoes].', 'Crush them.']);
});

test('lines under a heading still read properly', () => {
	assert.deepEqual(groups([t('Check the '), again('onions'), t(' are soft.')], more), [['onions', 'check they are soft', 'wash well']]);
	assert.deepEqual(groups([t('Wait until the '), again('chicken'), t(' timer shows 15 min.')], more), [['chicken', 'wait until the timer shows 15 min', 'wash well']]);
	assert.deepEqual(groups([t('Cook the '), again('rice'), t(' following the packet.')], more), [['rice', 'cook following the packet', 'wash well']]);
	assert.deepEqual(groups([t('Cut leaves from the '), again('pastry'), t(' trimmings.')], more), [['pastry', 'cut leaves from the trimmings', 'wash well']]);
	assert.deepEqual(groups([t('Cut leaves from spare '), again('pastry'), t('.')], more), [['pastry', 'cut leaves from spare [pastry]', 'wash well']]);
	assert.deepEqual(groups([t('If not cooked, roast the '), again('turkey'), t(' a little longer.')], more), [['turkey', 'if not cooked, roast it a little longer', 'wash well']]);
	assert.deepEqual(groups([t('While the sauce simmers, heat '), ref('oil'), t(' in a pan.')], more), [['oil', 'while the sauce simmers, heat it in a pan', 'wash well']]);
	assert.deepEqual(groups([t('Keep the roasting tin and vegetables for gravy.')], more), [['Roasting tin', 'keep the roasting tin and vegetables for gravy', 'wash well']]);
});

test('a small share of a whole chicken reads as pieces', () => {
	const chicken = { ingredientId: 'chicken', name: 'chicken', qty: '1 large (about 2kg)' };
	assert.deepEqual(listRow(chicken, undefined, 0.25), { amount: 'about 500g', name: 'bone-in chicken pieces' });
	assert.deepEqual(listRow(chicken, undefined, 0.75), { amount: '1', name: 'chicken (about 1½kg)' });
});
