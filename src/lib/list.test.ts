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
const groups = (...s: Parameters<typeof stepGroups>[0]) => stepGroups(s, 'The goal', r => r.name).map(g =>
	[g.kind === 'action' ? say(g.heading) : g.food?.name ?? g.title, ...g.rows.map(r => say([r])), ...g.lines.map(say)]);

test('every step is a heading and bullets', () => {
	assert.deepEqual(groups([t('Trim the '), ref('leeks', '4'), t('.')], [t('Wash well.')], [t('Cut into 1cm pieces.')]), [['leeks', 'trim', 'wash well', 'cut into 1cm pieces']]);
	assert.deepEqual(groups([t('Peel the '), ref('carrots'), t(' and cut into 5cm chunks.')]), [['carrots', 'peel', 'cut into 5cm chunks']]);
	assert.deepEqual(groups([t('Pull all the meat off the '), again('chicken'), t(' bones.')], [t('Put the meat in a dish.')]), [['chicken', 'pull all the meat off the bones', 'put the meat in a dish']]);
	assert.deepEqual(groups([t('Check the '), again('onions'), t(' are soft.')]), [['onions', 'check they are soft']]);
	assert.deepEqual(groups([t('Wait until the '), again('chicken'), t(' timer shows 15 min.')]), [['chicken', 'wait until the timer shows 15 min']]);
	assert.deepEqual(groups([t('Heat the oven to 220°C.')]), [['Oven', 'heat to 220°C']]);
	assert.deepEqual(groups([t('Bring to the boil.')], [t('Cover with a lid.')]), [['Pan', 'bring to the boil', 'cover with a lid']]);
	assert.deepEqual(groups([t('Stir in the '), ...items('a', 'b'), t('.')], [t('Cook for 1 min.')]), [['Stir in:', '[a]', '[b]'], ['Then', 'cook for 1 min']]);
	assert.deepEqual(groups([t('Add the '), ...items('a', 'b'), t('.')], [t('Add the '), ...items('c', 'd'), t('.')]), [['Add:', '[a]', '[b]', '[c]', '[d]']]);
	assert.deepEqual(groups([t('Spread the '), again('butter'), t(' over the '), again('turkey'), t(' skin.')]), [['butter', 'spread over the [turkey] skin']]);
	assert.deepEqual(groups([t('Do a little dance.')]), [['The goal', 'do a little dance']]);
});

test('headings do not break the sentence', () => {
	assert.deepEqual(groups([t('Cook the '), again('rice'), t(' following the packet.')]), [['rice', 'cook following the packet']]);
	assert.deepEqual(groups([t('Peel and finely chop the '), ref('onion'), t('.')]), [['onion', 'peel', 'finely chop']]);
	assert.deepEqual(groups([t('Keep the roasting tin and vegetables for gravy.')]), [['Roasting tin', 'keep the roasting tin and vegetables for gravy']]);
	assert.deepEqual(groups([t('Pour the sauce over the '), again('chicken'), t(' in the dish.')], [t('Mix well.')]), [['Sauce', 'pour over the [chicken] in the dish', 'mix well']]);
	assert.deepEqual(groups([t('Cut leaves from spare '), again('pastry'), t('.')]), [['pastry', 'cut leaves from spare [pastry]']]);
	assert.deepEqual(groups([t('Check the onion is soft.')]), [['Onion', 'check it is soft']]);
	assert.deepEqual(groups([t('Wait until the lamb timer shows 20 min.')]), [['Lamb', 'wait until the timer shows 20 min']]);
	assert.deepEqual(groups([t('If not cooked, roast the '), again('turkey'), t(' a little longer.')]), [['turkey', 'if not cooked, roast it a little longer']]);
	assert.deepEqual(groups([t('Take the tin out of the oven.')], [t('Close the tin.')]), [['Tin', 'take out of the oven', 'close']]);
});

test('headings for awkward openings', () => {
	assert.deepEqual(groups([t('While the sauce simmers, heat '), ref('oil'), t(' in a pan.')]), [['oil', 'while the sauce simmers, heat it in a pan']]);
	assert.deepEqual(groups([t('Roast longer if the juices are pink.')]), [['Oven', 'roast longer if the juices are pink']]);
});
