import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import type { Recipe, RowBody, Step, StepTimer } from '../recipes.ts';
import { RECIPES } from '../recipes.ts';
import { BY_HAND } from '../rows-by-hand.ts';
import { cookingOrder } from '../waits.ts';
import { normaliseRecipe, slug, unusedIngredients } from './normalise.ts';
import { importPrompt } from './prompt.ts';

type Raw = Record<string, any>;

const bodies = (step: Step) => (step.rows ?? []).flatMap(row => {
	const out: RowBody[] = [];
	for (let b: RowBody | undefined = row; b; b = b.then) out.push(b);
	return out;
});
const timersOf = (r: Recipe): StepTimer[] => r.steps!.standard.flatMap(bodies).flatMap(b => b.timer ?? []);

/** What the cook screen relies on, whatever the model answered. */
function assertSafe(r: Recipe) {
	const steps = r.steps!.standard;
	const ids = steps.map(s => s.id);
	assert.equal(new Set(ids).size, ids.length, 'step ids');
	const timers = timersOf(r);
	assert.equal(new Set(timers.map(t => t.id)).size, timers.length, 'timer ids');
	for (const t of timers) {
		assert.ok(t.id && t.name && t.seconds > 0);
		for (const x of t.reminders ?? []) assert.ok(x.text && (x.after ?? x.every)! < Math.max(t.seconds, ...(t.choices ?? []).map(c => c.seconds)));
	}
	for (const step of steps) {
		assert.ok(step.instructions!.length, step.id);
		const texts = [...step.instructions!, ...(step.rows ?? []).map(x => x.left), ...bodies(step).flatMap(b => [...b.lines, b.until ?? '', b.tip ?? ''])];
		for (const text of texts) {
			assert.equal(typeof text, 'string');
			for (const [, id] of text.matchAll(/\{([^}]*)\}/g)) assert.ok(step.refs!.some(x => x.ingredientId === id), `${step.id}: ${id}`);
			assert.doesNotMatch(text.replace(/\{[^{}]+\}/g, ''), /[{}]|undefined|\[object/);
		}
		for (const ref of step.refs!) assert.ok(typeof ref.qty === 'string' && typeof ref.name === 'string');
		for (const row of step.rows ?? []) assert.ok(row.left.trim(), `${step.id}: empty label`);
		if (step.waitFor) assert.ok(steps.slice(0, steps.indexOf(step)).some(s => s.id === step.waitFor!.id && s.timer! > (step.waitFor!.left ?? 0)));
	}
	if (r.kit) {
		const used = Object.values(r.kit.uses).flat();
		assert.ok(Object.keys(r.kit.uses).every(id => ids.includes(id)));
		assert.deepEqual([...new Set(used)].sort(), r.kit.items.map(i => i.id).sort());
	}
	cookingOrder(r.id, steps);
}

function warnings<T>(run: () => T): { result: T; warned: string[] } {
	const warned: string[] = [];
	const real = console.warn;
	console.warn = (...a: unknown[]) => { warned.push(a.join(' ')); };
	try { return { result: run(), warned }; } finally { console.warn = real; }
}

const ACTION = /^(?:add|mix|stir|simmer|boil|bake|roast|rest|cool|brown|check|serve|roll|toss|top|put|rub|push|fry|blitz|divide|microwave|reheat)\b/i;

// ── The seven recipes in rows-by-hand.ts, turned into what the model should answer ──

const STORED = [...JSON.parse(readFileSync('src/lib/rows.fixture.json', 'utf8')), ...RECIPES] as Recipe[];

function handAnswer(id: string): Raw {
	const hand = BY_HAND[id];
	const recipe = STORED.find(r => r.id === id)!;
	const steps = recipe.steps!.standard;
	const plain = (t: string) => t.replace(/^~/, '').replace(/\{#([^}]+)\}/g, 'some').replace(/\{=([^}]+)\}/g, '$1');
	const body = (b: RowBody): Raw => ({ ...b, lines: b.lines.map(plain), ...(b.then ? { then: body(b.then) } : {}) });
	return {
		title: recipe.title, ingredients: recipe.ingredients!.standard, kit: hand.kit,
		steps: { standard: hand.steps.map(s => {
			const refs = s.from.flatMap(f => steps.find(x => x.id === f)!.refs ?? []);
			return {
				id: s.from.at(-1), section: s.section, goal: s.section, action: s.section === 'Prep' ? 'prep' : 'cook', kit: Object.fromEntries(Object.entries(s.use ?? {}).map(([k, v]) => [k, v === 0 ? null : v])),
				instructions: ['Follow the rows.'], refs, waitFor: s.waitFor, rows: s.rows.map(r => ({ left: r.left, ...body(r) }))
			};
		}) }
	};
}

for (const id of Object.keys(BY_HAND)) test(`model answer comes through unchanged: ${id}`, () => {
	const raw = handAnswer(id);
	const { result: r, warned } = warnings(() => normaliseRecipe(structuredClone(raw)));
	assert.deepEqual(warned, []);
	assertSafe(r);
	r.steps!.standard.forEach((step, i) => {
		assert.deepEqual(flat(step).map(x => x.map(b => b.slice(0, 3))), flat(raw.steps.standard[i]).map(x => x.map(b => b.slice(0, 3))), step.id);
		assert.doesNotMatch(step.rows![0].left, ACTION);
	});
});

// ── The first mock-up, which still has actions on the left: they are repaired ──

const page = readFileSync('docs/cook-screen/mockup-seven-recipes.html', 'utf8');
const MOCKUP: Record<string, { kit: string[][]; S: Raw[] }> = JSON.parse(runInNewContext(`${page.slice(page.indexOf('const m=s=>'), page.indexOf('const I={'))};JSON.stringify(R)`));
const TYPE: Record<string, string> = { blend: 'blender', micro: 'microwave' };
const AMOUNT = /^((?:a (?:few|little|handful(?: of)?)|about|[\d½¼–.× -]+\s?(?:kg|g|ml|tbsp|tsp|cloves?|rounded tbsp|rounded tsp|tins?|sticks?|rashers|large|small|bulb)?)\b)?\s*(.*)$/;

function answerFor(title: string): Raw {
	const { kit, S } = MOCKUP[title];
	const ingredients = new Map<string, Raw>();
	const steps: Raw[] = [];
	let wait: Raw | undefined;
	S.forEach((s, i) => {
		const id = (at: number) => `step-${at}`;
		if (s.brk) {
			const { of, at, t: _, d, h } = s.brk;
			wait = { id: id(S.findIndex(x => x.id === of)), ...(at ? { left: at * 60 } : {}), ready: d, hint: h };
			return;
		}
		const refs: Raw[] = [];
		const text = (html: string) => html.replace(/<br>(?=<mark)/g, ' ').replace(/<br>/g, ', ').replace(/<mark[^>]*>(.*?)<\/mark>/g, (_all, food: string) => {
			const [, qty = '', name] = food.match(AMOUNT)!;
			const words = slug(name).split('-').map(w => w.replace(/s$/, ''));
			const from = s.s !== 'Prep' ? [...ingredients.values()].find(x => x.prep && slug(x.name).split('-').some((w: string) => words.includes(w.replace(/s$/, '')))) : undefined;
			const ingredientId = from ? `mix-${slug(food)}` : slug(food);
			if (!from && !ingredients.has(ingredientId)) ingredients.set(ingredientId, { id: ingredientId, name, qty, prep: s.s === 'Prep' });
			if (!refs.some(x => x.ingredientId === ingredientId)) refs.push({ ingredientId, name, qty: qty.trim(), ...(from ? { mix: true, of: from.id } : {}) });
			return `{${ingredientId}}`;
		});
		const rows = s.r.map(([left, lines, sign, mins, after]: any[]) => {
			// The mock-up rounds 8–10 min to 9. The import rings at the shorter time
			mins = +(lines.join(' ').match(/(\d+)–\d+ min/)?.[1] ?? mins);
			const row: Raw = { left: text(left), lines: lines.map(text), ...(sign ? { [sign[0] === '!' ? 'until' : 'tip']: text(sign.replace('!', '')) } : {}), ...(mins ? { timer: { seconds: mins * 60, name: s.s } } : {}) };
			for (const x of after ?? []) {
				row.then ??= { lines: [] };
				if (typeof x === 'number') row.then.timer = { seconds: x * 60, name: s.s };
				else if (x[0] === '!') row.then.until = x.slice(1);
				else row.then.lines.push(text(x));
			}
			return row;
		});
		steps.push({
			id: id(i), section: s.s, goal: s.s, action: s.s === 'Prep' ? 'prep' : 'cook', refs, rows,
			instructions: rows.map((r: Raw) => [r.left, ...r.lines].join(', ')),
			kit: Object.fromEntries(Object.entries(s.u ?? {}).map(([k, v]) => [k, v === 0 ? null : v])),
			...(wait ? { waitFor: wait } : {})
		});
		wait = undefined;
	});
	return { title, serves: 4, totalMins: 60, difficulty: 'easy', tags: [], ingredients: [...ingredients.values()].map(({ prep: _, ...x }) => x), kit: kit.map(([id, type, name]) => ({ id, type: TYPE[type] ?? type, name: name ?? id })), steps: { standard: steps } };
}

const flat = (r: { rows?: Raw[] }) => (r.rows ?? []).map(x => { const out: Raw[] = []; for (let b: Raw | undefined = x; b; b = b.then) out.push([b.left, b.lines, b.until?.replace(/^until /, ''), b.timer?.seconds]); return out; });

for (const title of Object.keys(MOCKUP)) test(`an old-style answer is put right: ${title}`, () => {
	const raw = answerFor(title);
	const { result: r, warned } = warnings(() => normaliseRecipe(structuredClone(raw)));
	assert.deepEqual(warned, []);
	assertSafe(r);
	const steps = r.steps!.standard;
	assert.equal(steps.length, raw.steps.standard.length);
	steps.forEach((step, i) => {
		const given = raw.steps.standard[i];
		assert.ok(step.rows, step.id);
		const tokens = (rows: unknown) => [...JSON.stringify(rows).matchAll(/\{([^{}"]+)\}/g)].map(m => m[1]).sort();
		assert.deepEqual(tokens(step.rows), tokens(given.rows), 'every ingredient kept');
		const times = (x: { rows?: Raw[] }) => flat(x).flat().map(b => b[3]).filter(Boolean);
		assert.deepEqual(times(step), times(given), 'every timer kept');
		const said = JSON.stringify(step.rows).toLowerCase();
		for (const row of given.rows) if (/^(?:add|mix|stir in|toss|rub on|fry|roll|divide|serve|check)$/i.test(row.left)) assert.ok(said.includes(row.left.toLowerCase()), `${step.id} keeps "${row.left}"`);
		assert.equal(step.waitFor?.id, given.waitFor?.id);
		assert.equal(step.waitFor?.ready, given.waitFor?.ready);
		for (const ref of given.refs.filter((x: Raw) => x.mix)) assert.ok(step.refs!.find(x => x.ingredientId === ref.ingredientId)!.mix, 'prepared food stays blue');
	});
	assert.equal(r.kit!.items.length, raw.kit.length);
	for (const { id, kit } of raw.steps.standard) {
		assert.deepEqual(r.kit!.uses[id] ?? [], Object.keys(kit));
		assert.deepEqual(r.kit!.holds![id] ?? {}, Object.fromEntries(Object.entries(kit).filter(([, v]) => v !== null)));
	}
	assert.deepEqual(unusedIngredients(r), []);
});

test('the example in the instructions follows its own rules', () => {
	const lines = importPrompt('').split('\n');
	const steps = lines.filter(l => l.startsWith('{"id"')).map(l => JSON.parse(l));
	const kit = JSON.parse(`{${lines.find(l => l.startsWith('"kit": ['))}}`).kit;
	const ingredients = [['onion', '1'], ['garlic', '3 cloves'], ['oil', '2 tbsp'], ['tomatoes', '800g'], ['feta', '200g']].map(([id, qty]) => ({ id, name: id, qty }));
	const { result: r, warned } = warnings(() => normaliseRecipe({ title: 'Example', ingredients, kit, steps: { standard: steps } }));
	assert.deepEqual(warned, []);
	assertSafe(r);
	assert.equal(steps.length, 6);
	const [, , fry, simmer, mash, add] = r.steps!.standard;
	assert.ok(r.steps!.standard.every(s => s.rows));
	assert.deepEqual([fry.timer, simmer.timer, simmer.timerName], [480, 1200, 'Sauce']);
	assert.equal(mash.during, 'simmer-sauce');
	assert.deepEqual(add.waitFor, { id: 'simmer-sauce', ready: 'Add the feta now' });
	assert.deepEqual(r.kit!.uses, { 'fry-onion': ['pan'], 'simmer-sauce': ['pan'], 'mash-feta': ['bowl'], 'add-feta': ['pan', 'bowl'] });
	assert.deepEqual(r.kit!.holds!['add-feta'], { pan: 'sauce, feta', bowl: '' });
});

// ── Broken answers ──

const FOODS = [{ id: 'butter', name: 'butter', qty: '50g' }, { id: 'onion', name: 'onion', qty: '1' }];
const REFS = [{ ingredientId: 'butter', name: 'butter', qty: '50g' }];
const one = (step: Raw, more: Raw = {}) => {
	const { result } = warnings(() => normaliseRecipe({ title: 'T', ingredients: structuredClone(FOODS), steps: { standard: [{ id: 'a', instructions: ['Melt the {butter}.'], refs: structuredClone(REFS), ...step }] }, ...more }));
	assertSafe(result);
	return { recipe: result, step: result.steps!.standard[0] };
};

test('rows of the wrong shape fall back to the instructions', () => {
	for (const rows of ['Melt', 5, null, {}, [], [null], ['x'], [{}], [{ left: 'Melt' }], [{ left: '', lines: [] }], [{ left: 'Melt', lines: 'x'.repeat(0) }], [{ left: 'A label far too long to fit in the column', lines: ['{butter}'] }]]) {
		const { step } = one({ rows });
		assert.equal(step.rows, undefined, JSON.stringify(rows));
		assert.deepEqual(step.instructions, ['Melt the {butter}.']);
	}
});

test('rows without instructions still give the plain view something to show', () => {
	const { step } = one({ instructions: undefined, rows: [{ left: 'Add', lines: ['{butter}', 'stir'], until: 'melted' }] });
	assert.deepEqual(step.instructions, ['Add: {butter}, stir, until melted.']);
	assert.equal(step.rows!.length, 1);
});

test('unknown tokens become words, and broken brackets are mended', () => {
	const { step } = one({ rows: [{ left: '{{butter}}', lines: ['melt with the {mix-garlic-paste}', 'add to {salt}ed water'] }] });
	assert.equal(step.rows![0].left, '{butter}');
	assert.deepEqual(step.rows![0].lines, ['melt with the garlic paste', 'add to salted water']);
});

test('a token written with the name instead of the id keeps its amount', () => {
	const r = normaliseRecipe({ title: 'T', ingredients: [{ id: 'soy-sauce', name: 'soy sauce', qty: '2 tbsp' }], steps: { standard: [
		{ id: 'a', instructions: ['Add the {soy sauce}.'], refs: [{ ingredientId: 'soy-sauce', name: 'soy sauce', qty: '2 tbsp' }], rows: [{ left: 'Add', lines: ['{Soy sauce}'] }] }
	] } });
	assertSafe(r);
	assert.deepEqual(r.steps!.standard[0].rows![0].lines, ['{soy-sauce}']);
	assert.deepEqual(r.steps!.standard[0].instructions, ['Add the {soy-sauce}.']);
});

test('an action on the left moves right only when the pan is certain', () => {
	const refs = [{ ingredientId: 'butter', name: 'butter', qty: '50g' }, { ingredientId: 'onion', name: 'onion', qty: '1' }];
	const fix = (row: Raw, kit: Raw, before: Raw[] = []) => many([...before, { id: 'z', instructions: ['Go.'], refs, kit, rows: [row] }], [{ id: 'pan', type: 'pan', name: 'x' }, { id: 'bowl', type: 'bowl', name: 'x' }, { id: 'oven', type: 'oven', name: 'x' }]).steps!.standard.at(-1)!.rows!.map(r => [r.left, ...r.lines]);
	const both = ['{butter}', '{onion}'];
	const named = { id: 'y', kit: { pan: 'x' }, rows: [{ left: 'Large pan', lines: ['heat'] }] };
	assert.deepEqual(fix({ left: 'Add', lines: both }, { pan: 'x' }, [named]), [['Large pan', 'add', ...both]]);
	assert.deepEqual(fix({ left: 'Stir in', lines: [...both, 'keep stirring'] }, { pan: 'x' }), [['Pan', 'stir in', ...both, 'keep stirring']]);
	assert.deepEqual(fix({ left: 'Add', lines: ['{butter}', 'stir'] }, { pan: 'x' }), [['Pan', 'add {butter}', 'stir']]);
	assert.deepEqual(fix({ left: 'Frying pan', lines: ['stir'] }, { pan: 'x' }, [named]), [['Large pan', 'stir']], 'one pan, one name');
	assert.deepEqual(fix({ left: 'Bake', lines: ['put in the oven'], timer: { seconds: 60, name: 'Pie' } }, { oven: 'pie' }), [['Pie', 'put in the oven', 'bake']]);
	// The bowl was emptied, so the food does not go in it
	assert.deepEqual(fix({ left: 'Add', lines: both }, { bowl: '' }), [['Add', ...both]]);
	assert.deepEqual(fix({ left: 'Add', lines: both }, {}), [['Add', ...both]]);
	assert.deepEqual(fix({ left: 'Roll', lines: ['into 12 balls'] }, { bowl: 'x' }), [['Roll', 'into 12 balls']]);
	assert.deepEqual(fix({ left: 'Rest', lines: ['with foil on top'] }, { bowl: 'x' }), [['Rest', 'with foil on top']]);
});

test('an empty label is mended or joined to the one above', () => {
	assert.deepEqual(one({ rows: [{ left: '', lines: ['{butter}', 'melt'] }] }).step.rows, [{ left: '{butter}', lines: ['melt'] }]);
	assert.deepEqual(one({ rows: [{ left: 'Add', lines: ['{butter}'] }, { left: ' ', lines: ['stir'], timer: { seconds: 60 } }] }).step.rows!.map(r => [r.left, r.lines, r.timer?.seconds]), [['Add', ['{butter}', 'stir'], 60]]);
	assert.deepEqual(one({ rows: [{ left: 'Add {butter}', lines: ['stir'] }] }).step.rows, [{ left: 'Add', lines: ['{butter}', 'stir'] }]);
	assert.deepEqual(one({ rows: [{ left: 'Add:', lines: '{butter}' }] }).step.rows, [{ left: 'Add', lines: ['{butter}'] }]);
});

test('rows that lose an ingredient are not used, but their timer is', () => {
	const { step } = one({ rows: [{ left: 'Melt', lines: ['over a low heat'], timer: { seconds: 300, name: 'Butter' } }] });
	assert.equal(step.rows, undefined);
	assert.deepEqual([step.timer, step.timerName], [300, 'Butter']);
});

test('timers: own ids, sensible lengths, reminders and choices that can happen', () => {
	const timer = (t: unknown, lines = ['melt']) => one({ rows: [{ left: '{butter}', lines, timer: t }] }).step.rows![0].timer;
	for (const bad of [0, -5, '60', NaN, null]) assert.equal(timer({ seconds: bad, name: 'x' }), undefined);
	assert.equal(timer(60), undefined);
	assert.equal(timer({ seconds: 600, name: 'x' }, ['cook for 8-10 min'])!.seconds, 480);
	assert.deepEqual(timer({ seconds: 600, name: 'x', reminders: [{ after: 600, text: 'late' }, { every: 900, text: 'never' }, { every: 60 }, { text: 'when?' }, { after: 300, text: 'Stir' }] })!.reminders, [{ after: 300, text: 'Stir' }]);
	assert.equal('choices' in timer({ seconds: 600, name: 'x', choices: [{ label: '4kg', seconds: 600 }] })!, false);
	const turkey = timer({ seconds: 1, name: 'Turkey', choices: [{ label: '4kg', seconds: 9900 }, { label: '6kg', seconds: 12600 }], reminders: [{ every: 10000, text: 'Baste' }] })!;
	assert.deepEqual([turkey.seconds, turkey.choices!.length, turkey.reminders!.length], [9900, 2, 1]);
	const twice = { left: '{butter}', lines: ['melt'], timer: { id: 'same', seconds: 60, name: 'x' }, then: { lines: ['stir'], timer: { id: 'same', seconds: 1200, name: 'y' } } };
	const { recipe, step } = one({ rows: [twice] });
	assert.deepEqual(timersOf(recipe).map(t => t.id), ['a', 'a-2']);
	assert.deepEqual([step.timer, step.timerName], [1200, 'y'], 'other steps wait for the long one');
});

const many = (steps: Raw[], kit?: unknown) => {
	const { result } = warnings(() => normaliseRecipe({ title: 'T', ingredients: structuredClone(FOODS), kit, steps: { standard: steps.map(s => ({ instructions: ['Stir.'], refs: [], rows: [{ left: 'Mix', lines: ['stir'] }], ...s })) } }));
	assertSafe(result);
	return result;
};
const long = { rows: [{ left: 'Simmer', lines: ['cover'], timer: { seconds: 1800, name: 'Stew' } }] };

test('two steps with one id are told apart, with their own pans', () => {
	const r = many([{ id: 'a', kit: { pan: 'x' } }, { id: 'a', kit: { oven: 'y' } }], [{ id: 'pan', type: 'pan', name: 'x' }]);
	assert.deepEqual(r.steps!.standard.map(s => s.id), ['a', 'a-2']);
	assert.deepEqual(r.kit!.uses, { a: ['pan'], 'a-2': ['oven'] });
});

test('pans: unused, unknown and badly written ones go', () => {
	const kit = [{ id: 'Big Pan', type: 'frying pan', name: 'stew' }, { id: 'pan-2', type: 'pan', name: 'stew' }, { id: 'spare', type: 'pot', name: 'z' }, { id: 'wand', type: 'wand' }, null, 'pan'];
	const r = many([{ id: 'a', kit: { 'Big Pan': 'onion', 'pan-2': 3, wand: 'x', ghost: 'y' } }, { id: 'b', kit: ['pan-2'] }, { id: 'c', kit: 'pan' }], kit);
	assert.deepEqual(r.kit, { items: [{ id: 'big-pan', type: 'pan', name: 'stew' }, { id: 'pan-2', type: 'pan', name: 'stew 2' }], uses: { a: ['big-pan', 'pan-2'], b: ['pan-2'] }, holds: { a: { 'big-pan': 'onion' } } });
	for (const bad of [undefined, 'pan', {}, [], [{ id: 'spare', type: 'pot' }]]) assert.equal(many([{ id: 'a' }], bad).kit, undefined);
});

test('a wait needs a timer that is already running', () => {
	const wait = (waitFor: unknown, first: Raw = long) => many([{ id: 'a', ...first }, { id: 'b', during: 'a' }, { id: 'c', waitFor }]).steps!.standard[2].waitFor;
	assert.deepEqual(wait({ id: 'a', ready: 'Check the stew', hint: '' }), { id: 'a', ready: 'Check the stew' });
	assert.deepEqual(wait({ id: 'a', left: 1200, ready: 'Start the rice now' }), { id: 'a', left: 1200, ready: 'Start the rice now' });
	for (const bad of [{ id: 'ghost' }, { id: 'c' }, { id: 'a', left: 1800 }, {}, 'a', null]) assert.equal(wait(bad), undefined, JSON.stringify(bad));
	assert.equal(wait({ id: 'a' }, {}), undefined);
	assert.equal(many([{ id: 'a', ...long }, { id: 'b', waitFor: { id: 'a' } }]).steps!.standard[1].waitFor, undefined, 'its timer is still on the screen');
	assert.ok(many([{ id: 'a', ...long }, { id: 'b', waitFor: { id: 'a', left: 1200 } }]).steps!.standard[1].waitFor);
});

test('prepared food is marked, even when it is named like the shopping', () => {
	const cook = (id: string, ref: Raw) => ({ id, action: 'cook', instructions: [`Fry the {${ref.ingredientId}}.`], refs: [ref], rows: [{ left: `{${ref.ingredientId}}`, lines: ['fry'] }] });
	const r = many([
		{ id: 'chop', action: 'prep', instructions: ['Peel and chop the {onion}.'], refs: [{ ingredientId: 'onion', name: 'onion', qty: '1' }], rows: [{ left: '{onion}', lines: ['peel', 'chop finely'] }] },
		cook('fry', { ingredientId: 'onion', name: 'chopped onion', qty: '1' }),
		cook('melt', { ingredientId: 'butter', name: 'butter', qty: '50g' }),
		cook('mix', { ingredientId: 'mix-herb-butter', name: 'herb butter', qty: '', of: 'ghost' })
	]);
	const blue = r.steps!.standard.map(s => !!(s.refs![0].mix || s.refs![0].of));
	assert.deepEqual(blue, [false, true, false, true]);
	assert.equal(r.steps!.standard[3].refs![0].of, undefined);
});

test('food picked up for the first time has its amount, but not when it is mentioned again', () => {
	const cook = (id: string) => ({ id, action: 'cook', instructions: ['Cook the {rice}.'], refs: [{ ingredientId: 'rice', name: 'rice', qty: '' }] });
	const r = normaliseRecipe({ title: 'T', ingredients: [{ id: 'rice', name: 'rice', qty: 'to serve' }], steps: { standard: [cook('a'), cook('b')] } });
	assert.deepEqual(r.steps!.standard.map(s => s.refs![0].qty), ['to serve', '']);
});

test('garlic is peeled and plain words get their amount in the rows too', () => {
	const r = normaliseRecipe({ title: 'T', ingredients: [{ id: 'garlic', name: 'garlic', qty: '2 cloves' }, { id: 'flour', name: 'flour', qty: '50g' }], steps: { standard: [
		{ id: 'a', instructions: ['Crush the {garlic}.'], refs: [{ ingredientId: 'garlic', name: 'garlic', qty: '2 cloves' }], rows: [{ left: '{garlic}', lines: ['crush'] }] },
		{ id: 'b', instructions: ['Stir in the flour.'], refs: [], rows: [{ left: 'Stir in', lines: ['flour'] }] }
	] } });
	assertSafe(r);
	assert.deepEqual(r.steps!.standard[0].rows![0].lines, ['peel', 'crush']);
	assert.deepEqual(r.steps!.standard[1].rows![0].lines, ['{flour}']);
});

test('nonsense anywhere never throws', () => {
	warnings(() => normaliseRecipe({ title: 'T', ingredients: [{ id: 'garlic (2', name: 'garlic', qty: '2' }], steps: [{ id: 'a', action: 'cook', instructions: ['Crush the {garlic (2}.'], refs: [{ ingredientId: 'garlic (2', name: 'garlic', qty: '' }] }] }));
	const junk = [undefined, null, 0, 7, '', 'x', [], [null], ['x'], {}, { id: 3 }, [{ id: 3, name: 4, qty: 5 }], [[1]]];
	for (const x of junk) {
		for (const key of ['title', 'subtitle', 'ingredients', 'steps', 'kit', 'tags', 'serves', 'difficulty']) {
			const raw = { title: 'T', ingredients: structuredClone(FOODS), kit: [{ id: 'pan', type: 'pan', name: 'x' }], steps: { standard: [{ id: 'a', instructions: ['Stir.'], refs: [] }] }, [key]: x };
			assertSafe(warnings(() => normaliseRecipe(raw)).result);
		}
		for (const key of ['id', 'section', 'goal', 'action', 'note', 'rows', 'instructions', 'refs', 'kit', 'timer', 'timerName', 'during', 'waitFor', 'optional']) one({ [key]: x });
		for (const key of ['left', 'lines', 'until', 'tip', 'timer', 'then']) one({ rows: [{ left: '{butter}', lines: ['melt'], [key]: x }] });
	}
});
