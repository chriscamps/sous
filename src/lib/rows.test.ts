import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cookScreen, handFor, type Bit, type Choices, type Shown } from './rows.ts';
import { BY_HAND } from './rows-by-hand.ts';
import { RECIPES, type Recipe, type Step } from './recipes.ts';
import { forServings } from './servings.ts';
import { tracksOf } from './kit.ts';

// The recipes as they are stored on the test site
const stored = JSON.parse(readFileSync(new URL('./rows.fixture.json', import.meta.url), 'utf8')) as Recipe[];
const recipes = [...stored, ...RECIPES];
const find = (id: string) => recipes.find(r => r.id === id)!;
const PIE = 'chicken-leek-and-parsley-pie-3', CURRY = 'home-style-lamb-curry', TURKEY = 'roast-turkey-with-rosemary-thyme-lemon-butter';

const screen = (id: string, choices: Choices = {}) => cookScreen(forServings(find(id), choices.servings ?? 1), 'standard', choices);
const foods = (steps: Shown[]) => steps.flatMap(s => s.rows.flatMap(r => [...r.left, ...r.parts.flatMap(p => (p.kind === 'line' ? p.bits : []))]).filter(b => b.tone).map(b => ({ step: s.id, ...b })));
const toneOf = (steps: Shown[], step: string, text: RegExp) => foods(steps).find(b => b.step === step && text.test(b.text))?.tone;
const say = (bits: Bit[]) => bits.map(b => b.text).join('');
const linesOf = (s: Shown) => s.rows.map(r => [say(r.left), ...r.parts.map(p => (p.kind === 'line' ? say(p.bits) : p.kind === 'timer' ? `>${p.timer.seconds}` : p.text))]);
const timersOf = (steps: Shown[]) => steps.flatMap(s => s.rows.flatMap(r => r.parts.flatMap(p => (p.kind === 'timer' ? [p.timer] : []))));

test('all seven recipes use their hand-written rows, with nothing left unread', () => {
	assert.equal(Object.keys(BY_HAND).length, 7);
	for (const id of Object.keys(BY_HAND)) {
		assert.ok(handFor(find(id), 'standard'), id);
		const { steps, kit } = screen(id);
		assert.ok(kit, id);
		assert.ok(steps.every(s => s.band || s.rows.every(r => r.left.length && r.parts.length)), id);
		assert.doesNotMatch(JSON.stringify(steps.map(s => [s.rows, s.band])), /[{][#=]?mix-|\{#|\{=|"text":"[^"]*[{}]/, id);
		assert.deepEqual(Object.keys(kit.uses).filter(u => !steps.some(s => s.id === u)), [], id);
		assert.ok(tracksOf(kit, steps).every(t => t.cells.includes('use')), id);
		const ids = timersOf(steps).map(t => t.id);
		assert.equal(new Set(ids).size, ids.length, id);
	}
});

test('a recipe whose steps have changed goes back to its own words', () => {
	const pie = structuredClone(find(PIE));
	pie.steps!.standard[4].id = 'something-new';
	assert.equal(handFor(pie, 'standard'), null);
	assert.ok(cookScreen(pie, 'standard').steps.length > 10);
	const swapped = structuredClone(find(CURRY));
	swapped.steps!.standard.find(s => s.id === 'fry-lamb')!.refs = [];
	assert.equal(handFor(swapped, 'standard'), null);
	assert.equal(handFor(find('spaghetti-meatballs'), 'simple'), null);
});

test('blue for what an earlier step got ready, yellow for what is new', () => {
	const curry = screen(CURRY).steps;
	assert.equal(toneOf(curry, 'peel-garlic', /garlic/), 'new');
	assert.equal(toneOf(curry, 'blitz-puree', /4 cloves peeled garlic/), 'prepared');
	assert.equal(toneOf(curry, 'blitz-puree', /2 onions, in quarters/), 'prepared');
	assert.equal(toneOf(curry, 'blitz-puree', /water/), 'new');
	assert.equal(toneOf(curry, 'add-stalks', /stalks/), 'prepared');
	assert.equal(toneOf(curry, 'fry-lamb', /lamb/), 'new');
	const pie = screen(PIE).steps;
	assert.equal(toneOf(pie, 'cook-leeks', /4 large leeks/), 'prepared');
	assert.equal(toneOf(pie, 'cook-leeks', /butter/), 'new');
	assert.equal(toneOf(pie, 'cover-pie', /milk/), 'new'); // used before, but never prepared
	const balls = screen('spaghetti-meatballs').steps;
	assert.equal(toneOf(balls, 'p-4', /garlic/), 'prepared');
	assert.equal(toneOf(balls, 'p-4', /pork/), 'new');
	assert.equal(toneOf(screen('courgette-pasta-bake').steps, 'serve', /basil/), 'prepared');
	assert.equal(toneOf(screen(TURKEY).steps, 'make-butter', /200g soft butter/), 'prepared');
});

test('every amount follows the servings', () => {
	const pie = screen(PIE, { servings: 0.5 }).steps;
	assert.deepEqual(linesOf(pie[0]), [['1 onion', 'peel', 'cut ½ into quarters', 'chop ½ finely']]);
	assert.ok(foods(pie).some(b => b.text === '½ quartered onion'));
	assert.ok(foods(pie).some(b => b.text === '40g butter'));
	assert.ok(linesOf(pie.find(s => s.id === 'prep-parsley')!)[0].includes('measure 1 rounded tbsp'));
	const balls = screen('spaghetti-meatballs', { servings: 2 }).steps;
	assert.match(linesOf(balls.find(s => s.id === 'p-6')!)[0][1], /^roll into 24–28 balls/);
	assert.ok(foods(balls).some(b => b.text === '2 eggs'));
	assert.ok(linesOf(balls[0])[0].includes('put 100g in a small bowl'));
	assert.ok(foods(screen('microwave-orange-soy-salmon-parcels', { servings: 2 }).steps).some(b => b.text === '4 salmon fillets'));
});

test('a much smaller joint gets a reminder to check it early, on the right timer', () => {
	const chicken = timersOf(screen(PIE, { servings: 0.5 }).steps).find(t => t.id === 'chicken')!;
	assert.deepEqual(chicken.reminders, [{ after: 1800, text: 'Check the chicken. The juices should run clear' }]);
	const turkey = timersOf(screen(TURKEY, { servings: 0.5 }).steps).find(t => t.id === 'turkey')!;
	assert.equal(turkey.reminders!.length, 2);
	assert.match(turkey.reminders![1].text, /^Check the turkey\./);
	assert.equal(timersOf(screen(PIE).steps).find(t => t.id === 'chicken')!.reminders, undefined);
});

test('waits are bands, each on the timer it is about', () => {
	const bands = (id: string) => screen(id).steps.flatMap(s => (s.band ? [[s.band.stepId, s.band.timer.id, s.band.left, s.band.title]] : []));
	assert.deepEqual(bands(CURRY), [['add-stalks', 'lamb', 1200, 'Wait to start the rice'], ['add-stalks', 'lamb', undefined, 'Wait for the lamb']]);
	assert.deepEqual(bands('roast-lamb-with-potatoes').map(b => b[1]), ['roast', 'rest']);
	assert.deepEqual(bands('spaghetti-meatballs').map(b => b[1]), ['sauce', 'meatballs']);
	assert.deepEqual(bands(TURKEY), []);
	assert.equal(screen(CURRY).steps.find(s => s.band)!.section, 'While the lamb cooks');
});

test('missing ingredients are marked, and nothing is prepared that is not there', () => {
	const gone = (ids: string[], swap = false): Choices => ({
		status: ref => (ids.includes(ref.of ?? ref.ingredientId ?? '') ? (swap ? 'missing-sub' : 'missing-gap') : 'ok'),
		applies: a => !!a.whenMissing?.some(id => ids.includes(id)) || (!swap && !!a.whenGap?.some(id => ids.includes(id)))
	});
	const bake = screen('courgette-pasta-bake', gone(['garlic'])).steps;
	assert.ok(!bake.some(s => s.id === 'crush-garlic'));
	assert.equal(toneOf(bake, 'fry-courgettes', /garlic/), 'gap');
	assert.equal(toneOf(screen('courgette-pasta-bake', gone(['milk'], true)).steps, 'finish-sauce', /milk/), 'swap');
	const balls = foods(screen('spaghetti-meatballs', gone(['beef-mince'], true)).steps).map(b => b.text);
	assert.ok(balls.includes('500g pork mince') && !balls.some(t => /beef/.test(t)));
});

test('essentials only leaves out the extras', () => {
	const pie = screen(PIE, { essentialsOnly: true }).steps.find(s => s.id === 'cover-pie')!;
	assert.deepEqual(linesOf(pie)[0], ['350g puff pastry', 'roll out', 'cover the pie with it', 'brush with a little milk']);
	const turkey = screen(TURKEY, { essentialsOnly: true }).steps;
	assert.ok(!turkey.some(s => s.id === 'chill-overnight') && turkey.some(s => s.id === 'trim-turkey'));
	assert.ok(!turkey.some(s => s.rows.some(r => r.parts.some(p => p.kind === 'tip' && p.optional))));
	assert.ok(screen(TURKEY).steps.find(s => s.id === 'chill-overnight')!.optional);
});

const plain = (steps: Step[], more: Partial<Recipe> = {}): Recipe => ({ ...find(CURRY), id: 'no-rows', steps: { standard: steps } as Recipe['steps'], ...more });

test('a step without rows is still in two columns, and never gets a made-up goal', () => {
	const refs = [{ ingredientId: 'butter', name: 'butter', qty: '50g' }, { ingredientId: 'flour', name: 'flour', qty: '2 tbsp' }];
	const { steps } = cookScreen(plain([
		{ id: 'a', refs, instructions: ['Melt the {butter} in a pan.', 'Stir until it foams.'], timer: 120 },
		{ id: 'b', refs, instructions: ['Add the {butter} and {flour}.'] },
		{ id: 'c', instructions: ['Turn it over.', 'Optional: Add a lid.'] },
		{ id: 'd', goal: 'Rest the dough', instructions: ['Leave it alone.'], note: 'It will puff up.' }
	]), 'standard');
	assert.deepEqual(steps.map(linesOf), [
		[['50g butter', 'melt in a pan', 'stir until it foams', '>120']],
		[['Add', '50g butter', '2 tbsp flour']],
		[['', 'turn it over', 'add a lid']],
		[['Rest the dough', 'leave it alone', 'It will puff up.']]
	]);
	assert.equal(steps[0].rows[0].parts.at(-1)!.kind, 'timer');
});

test('every stored recipe can be shown without its rows', () => {
	for (const recipe of recipes) for (const level of Object.keys(recipe.steps ?? {})) {
		const { steps } = cookScreen({ ...recipe, id: 'no-rows' }, level);
		assert.ok(steps.length > 5 && steps.every(s => s.band || s.rows.length), recipe.id);
		assert.doesNotMatch(JSON.stringify(steps.map(s => s.rows)), /"text":"[^"]*[{}]/, recipe.id);
	}
});

test('imported rows: a wait on the longest timer, scaled cuts, and a check for a small joint', () => {
	const recipe = plain([
		{ id: 'cut', section: 'Prep', refs: [{ ingredientId: 'onions', name: 'onions', qty: '2' }], rows: [{ left: '{onions}', lines: ['cut 1 into quarters', 'chop 1 finely'] }] },
		{ id: 'stew', section: 'Cook', timer: 1800, timerName: 'Stew', rows: [{ left: 'simmer', lines: ['cover'], timer: { id: 't1', seconds: 60, name: 'Fry' }, then: { lines: ['lower the heat'], timer: { id: 't2', seconds: 1800, name: 'Stew' } } }] },
		{ id: 'rice', section: 'Cook', during: 'stew', rows: [{ left: 'Rice', lines: ['boil'] }] },
		{ id: 'eat', section: 'Serve', waitFor: { id: 'stew', ready: 'Taste the stew', hint: 'it should be thick' }, instructions: ['Serve.'] }
	]);
	const { steps } = cookScreen(forServings(recipe, 2), 'standard', { servings: 2 });
	assert.deepEqual(linesOf(steps[0]), [['4 onions', 'cut 2 into quarters', 'chop 2 finely']]);
	assert.equal(steps[1].rows[0].left[0].text, 'Simmer');
	const band = steps.find(s => s.band)!.band!;
	assert.deepEqual([band.timer.id, band.title, band.doneTitle, band.hint], ['t2', 'Wait for the stew', 'Taste the stew', 'it should be thick']);
	assert.deepEqual(linesOf(steps.at(-1)!), [['', 'serve']]);
});

test('the pie keeps one focus on the left in every step', () => {
	const { steps } = screen(PIE);
	assert.ok(steps.every(s => s.band || s.rows.length === 1));
	assert.deepEqual(steps.filter(s => !s.band && s.section !== 'Prep').map(s => say(s.rows[0].left)),
		['Large pot', 'Large pot', 'Second pan', 'Large pot', 'Chicken', 'Second pan', 'Second pan', 'Second pan', 'Leek sauce', 'Oven', '350g puff pastry', 'Pie']);
	assert.deepEqual(linesOf(steps[4])[0].slice(0, 4), ['Large pot', 'put in', '1 large chicken (about 2kg)', 'cover with water']);
});

test('every hand-written step has one focus on the left, never an action', () => {
	for (const id of Object.keys(BY_HAND)) for (const s of screen(id).steps.filter(s => !s.band)) {
		assert.equal(s.rows.length, 1, `${id} ${s.id}`);
		assert.doesNotMatch(say(s.rows[0].left), /^(?:add|mix|stir|simmer|boil|bake|roast|rest|cool|brown|check|serve|roll|toss|top|put|rub|push|fry|blitz|divide|microwave|reheat)\b/i, `${id} ${s.id}`);
	}
});
