import type { Kit, KitItem } from '../kit.js';
import type { Ingredient, Recipe, RowBody, Step, StepRef, StepRow, StepTimer } from '../recipes.js';
import { checkDuring } from '../waits.ts';

// Tidies the converted recipe so that a slip by the model never reaches the cook as a
// blank pill, a raw {token} or a broken timer.

export const slug = (s: string) =>
	s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'recipe';

const toNumber = (v: unknown, fallback: number) => {
	const n = typeof v === 'number' ? v : parseFloat(String(v));
	return Number.isFinite(n) && n > 0 ? n : fallback;
};

// "8-10 minutes" should ring at 8, so the cook checks before it is overdone
function earliest(seconds: number, text: string): number {
	for (const [, from, to, unit] of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)[\s-]*(min|h(?:ou)?r)/gi)) {
		const size = /^m/i.test(unit) ? 60 : 3600;
		if (seconds > +from * size && seconds <= +to * size) return Math.round(+from * size);
	}
	return seconds;
}

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const objects = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const texts = (v: unknown) => (Array.isArray(v) ? v : [v]).map(text).filter(Boolean);
const positive = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TOKEN = /\{([^{}]+)\}/g;
const tokensIn = (list: string[]) => list.flatMap(t => [...t.matchAll(TOKEN)].map(m => m[1]));

/** Every text in the rows, changed in place. */
function mapRows(rows: StepRow[], change: (text: string) => string) {
	for (const row of rows) {
		row.left = change(row.left);
		for (let body: RowBody | undefined = row; body; body = body.then) {
			body.lines = body.lines.map(change);
			if (body.until) body.until = change(body.until);
			if (body.tip) body.tip = change(body.tip);
		}
	}
}
function rowTexts(rows: StepRow[]): string[] {
	const out: string[] = [];
	mapRows(rows, t => { out.push(t); return t; });
	return out;
}
function rowTimers(rows: StepRow[]): StepTimer[] {
	const out: StepTimer[] = [];
	for (const row of rows) for (let body: RowBody | undefined = row; body; body = body.then) if (body.timer) out.push(body.timer);
	return out;
}

// The timer's id is given later, when all steps are known
function normaliseTimer(raw: unknown, said: string, fallbackName: string): StepTimer | undefined {
	if (!isObject(raw)) return undefined;
	const options = objects(raw.choices).map(c => ({ label: text(c.label), seconds: positive(c.seconds) })).filter(c => c.label && c.seconds);
	const choices = new Set(options.map(c => c.label)).size > 1 ? options : [];
	const given = positive(raw.seconds);
	const seconds = choices.length && !choices.some(c => c.seconds === given) ? Math.min(...choices.map(c => c.seconds)) : given && !choices.length ? earliest(given, said) : given;
	if (!seconds) return undefined;
	const longest = Math.max(seconds, ...choices.map(c => c.seconds));
	// A reminder after the end would never come
	const reminders = objects(raw.reminders).flatMap(r => {
		const [every, after, say] = [positive(r.every), positive(r.after), text(r.text)];
		const when = after ? { after } : { every };
		return say && (after || every) && (after || every) < longest ? [{ ...when, text: say }] : [];
	});
	const more = positive(raw.more);
	return { id: '', seconds, name: text(raw.name) || fallbackName, ...(choices.length ? { choices } : {}), ...(reminders.length ? { reminders } : {}), ...(more ? { more } : {}) };
}

function normaliseBody(raw: Raw, timerName: string, depth = 0): RowBody {
	const lines = (raw.lines === undefined ? [] : texts(raw.lines)).map(t => t.replace(/\.$/, ''));
	const until = text(raw.until).replace(/^until\s+/i, '').replace(/\.$/, '');
	const tip = text(raw.tip);
	const timer = normaliseTimer(raw.timer, [...lines, until].join(' '), timerName);
	const then = isObject(raw.then) && depth < 3 ? normaliseBody(raw.then, timer?.name ?? timerName, depth + 1) : undefined;
	const hasThen = then && (then.lines.length || then.until || then.timer || then.then);
	return { lines, ...(until ? { until } : {}), ...(tip ? { tip } : {}), ...(timer ? { timer } : {}), ...(hasThen ? { then } : {}) };
}

const isEmpty = (b: RowBody) => !b.lines.length && !b.until && !b.timer && !b.then;
const MAX_LABEL = 28;
const ONLY_TOKEN = /^\{+[^{}]+\}+$/;

/** The two-column rows, or none if a label cannot be repaired. The timers are kept either way. */
function normaliseRows(raw: unknown, timerName: string): { rows: StepRow[]; timers: StepTimer[] } {
	const rows: StepRow[] = [];
	let usable = true;
	for (const r of objects(raw)) {
		const row: StepRow = { left: text(r.left).replace(/[:.]$/, ''), ...normaliseBody(r, timerName) };
		if (isEmpty(row) && !row.left) continue;
		// "Add {butter}" is an action and the thing it is done to. focusLabels puts the pan on the left later
		const mixed = row.left.match(/^([^{}]+?)\s+(?:the\s+)?(\{+[^{}]+\}+)$/);
		if (mixed) { row.left = mixed[1]; row.lines.unshift(mixed[2]); }
		// "Salt" beside nothing says nothing to do
		if (isEmpty(row)) usable = false;
		const last = rows.at(-1);
		if (!row.left && last && !last.timer && !last.then && !last.until) {
			const { left: _, lines, ...rest } = row;
			Object.assign(last, rest, { lines: [...last.lines, ...lines] });
			continue;
		}
		if (!row.left && ONLY_TOKEN.test(row.lines[0] ?? '')) {
			if (row.lines.filter(t => ONLY_TOKEN.test(t)).length > 1) row.left = 'Add';
			else if (row.lines.length > 1) row.left = row.lines.shift()!;
		}
		if (!row.left || row.left.replace(/\{+[^{}]*\}+/g, '').length > MAX_LABEL) usable = false;
		rows.push(row);
	}
	return { rows: usable ? rows : [], timers: rowTimers(rows) };
}

/** The rows as sentences, for when the model gave no instructions. */
const sentences = (rows: StepRow[]) => rows.map(row => {
	const said: string[] = [];
	for (let b: RowBody | undefined = row; b; b = b.then) said.push([...b.lines, ...(b.until ? [`until ${b.until}`] : [])].join(', '));
	return `${row.left}: ${said.filter(Boolean).join('. Then ')}.`;
});

const ACTIONS = ['prep', 'mix', 'cook', 'add', 'boil', 'rest', 'serve'];

function normaliseStep(raw: Raw, i: number, ingredients: Ingredient[]): Step {
	const refs: StepRef[] = objects(raw.refs).filter(r => text(r.ingredientId)).map(r => {
		const { ingredientId, name, qty, mix, of, inline } = r;
		const id = text(ingredientId);
		const from = ingredients.some(x => x.id === of) ? text(of) : '';
		// The cook screen shows prepared food in another colour, so the mark must not be missing
		const prepared = mix === true || (id.startsWith('mix-') && !ingredients.some(x => x.id === id));
		return { ingredientId: id, name: text(name) || id, qty: text(qty), ...(prepared ? { mix: true } : {}), ...(from ? { of: from } : {}), ...(text(inline) ? { inline: text(inline) } : {}) };
	});
	const stepId = text(raw.id) || `step-${i + 1}`;
	const fixTokens = (line: string) => line.replace(/\{+\s*([^{}]+?)\s*\}+([a-z]+)?/g, (_, id: string, joined?: string) => {
		// "{salt}ed water" is a word, not an ingredient to add
		if (joined) return `${(refs.find(r => r.ingredientId === id)?.name ?? id).toLowerCase()}${joined}`;
		if (refs.some(r => r.ingredientId === id)) return `{${id}}`;
		// "{soy sauce}" for soy-sauce
		const same = refs.find(r => slug(r.ingredientId!) === slug(id));
		if (same) return `{${same.ingredientId}}`;
		// Made-up ids such as {inline-chicken} still name a real ingredient
		const bare = id.replace(/^(?:inline|repeat|mix)-/, '');
		const ingredient = ingredients.find(x => x.id === id || x.id === bare || slug(x.id) === slug(bare));
		if (ingredient && refs.some(r => r.ingredientId === ingredient.id)) return `{${ingredient.id}}`;
		if (ingredient) {
			// The amount for this step is unknown, so show the name alone rather than guess
			refs.push({ ingredientId: ingredient.id, name: ingredient.name, qty: '', inline: ingredient.name.toLowerCase() });
			return `{${ingredient.id}}`;
		}
		console.warn('Unknown token in step', stepId, id);
		return bare.replace(/-/g, ' ');
	}).trim();

	const timerName = text(raw.timerName) || text(raw.goal) || 'Timer';
	const { rows, timers } = normaliseRows(raw.rows, timerName);
	if (!rows.length && Array.isArray(raw.rows)) console.warn('Unusable rows in step', stepId);
	mapRows(rows, fixTokens);
	const written = raw.instructions === undefined ? texts(raw.text) : texts(raw.instructions);
	const instructions = (written.length ? written.map(fixTokens) : sentences(rows)).filter(Boolean);
	const old = positive(raw.timer);
	if (old && !timers.length) {
		timers.push({ id: '', seconds: earliest(old, instructions.join(' ')), name: timerName });
		const last = rows.at(-1);
		if (last) last.timer = timers[0];
	}
	// The plain view has one timer per step: the long one is what other steps wait for
	const main = timers.reduce<StepTimer | undefined>((a, b) => (a && a.seconds >= b.seconds ? a : b), undefined);
	const reminder = main?.reminders?.find(r => r.after && r.after < main.seconds);
	const wait = isObject(raw.waitFor) && text(raw.waitFor.id) ? raw.waitFor : undefined;
	const has = (key: string, value: unknown) => (value ? { [key]: value } : {});
	return {
		id: slug(stepId),
		...has('section', text(raw.section)),
		...has('goal', text(raw.goal)),
		...(ACTIONS.includes(text(raw.action)) ? { action: text(raw.action) as Step['action'] } : {}),
		...has('note', text(raw.note)),
		...(rows.length ? { rows } : {}),
		instructions,
		refs,
		...(main ? { timer: main.seconds } : {}),
		...has('timerName', text(raw.timerName) || (isObject(raw.rows) || Array.isArray(raw.rows) ? main?.name : '')),
		...(reminder ? { nudge: { after: reminder.after!, text: reminder.text } } : {}),
		...has('during', raw.during ? slug(text(raw.during)) : ''),
		...(wait ? { waitFor: { id: slug(text(wait.id)), ...has('left', positive(wait.left)), ...has('ready', text(wait.ready)), ...has('hint', text(wait.hint)) } as Step['waitFor'] } : {}),
		...(raw.optional === true ? { optional: true } : {}),
		...(raw.essential === false ? { essential: false } : {})
	};
}

// One name for two steps would mix up their pans and timers
function uniqueIds(steps: Step[]) {
	const used = new Set<string>();
	const timerIds = new Set<string>();
	for (const step of steps) {
		step.id = freeId(step.id, used);
		used.add(step.id);
		for (const timer of rowTimers(step.rows ?? [])) {
			timer.id = freeId(step.id, timerIds);
			timerIds.add(timer.id);
		}
	}
}

/** A wait only makes sense for a timer that an earlier step started. */
function checkWaits(steps: Step[]): Step[] {
	return steps.map((step, at) => {
		if (!step.waitFor) return step;
		const { waitFor, ...rest } = step;
		const from = steps.findIndex(s => s.id === waitFor.id);
		const left = waitFor.left ?? 0;
		// Straight after its own step, that step's timer is still on the screen
		return from >= 0 && from < (left ? at : at - 1) && left < (steps[from].timer ?? 0) ? step : rest;
	});
}

// The screen reads "no amount" as "already in the pan", so rice cooked "to serve" would not look like something to pick up
function fillFirstAmounts(steps: Step[], ingredients: Ingredient[]) {
	const seen = new Set<string>();
	for (const step of steps) for (const ref of step.refs!) {
		const id = ref.of ?? ref.ingredientId!;
		// "Crush 2 {garlic}" and "half of the {butter}" already say how much
		const said = new RegExp(`(?:\\d\\S*|\\b(?:half|some|rest))(?:\\s+of)?(?:\\s+the)?\\s+\\{${escaped(id)}\\}`, 'i');
		if (!seen.has(id) && !ref.qty && !ref.mix && !ref.inline && step.action !== 'prep' && !said.test(step.instructions!.join(' '))) ref.qty = ingredients.find(i => i.id === id)?.qty ?? '';
		seen.add(id);
	}
}

// An onion chopped in the prep is no longer a new ingredient, even if the model names it like one
function markPrepared(steps: Step[]) {
	const prepared = new Set<string>();
	for (const step of steps) {
		if (step.action === 'prep') {
			if (step.refs!.length === 1 && !step.refs![0].mix) prepared.add(step.refs![0].ingredientId!);
		} else for (const ref of step.refs!) if (!ref.mix && !ref.of && ref.qty && prepared.has(ref.ingredientId!)) ref.of = ref.ingredientId;
	}
}

// Rows that leave out something the instructions add would spoil the dish
function dropIncompleteRows(steps: Step[]) {
	const added = new Set<string>();
	for (const step of steps) {
		const amounts = step.refs!.filter(r => r.qty && !r.inline);
		if (step.rows) {
			const shown = rowTexts(step.rows);
			const tokens = new Set(tokensIn(shown));
			const plain = shown.join(' ').toLowerCase();
			const lost = tokensIn(step.instructions!).find(id => {
				const ref = amounts.find(r => r.ingredientId === id);
				return ref && !tokens.has(id) && !(added.has(ref.of ?? id) && plain.includes(ref.name.toLowerCase().split(' ').pop()!));
			});
			if (lost) {
				console.warn('Rows leave out an ingredient', step.id, lost);
				delete step.rows;
			}
		}
		for (const ref of amounts) added.add(ref.of ?? ref.ingredientId!);
	}
}

const KIT_TYPES: Record<string, string> = {
	pot: 'pot', pan: 'pan', dish: 'dish', tin: 'tin', bowl: 'bowl', board: 'board', blender: 'blender', microwave: 'microwave', oven: 'oven',
	saucepan: 'pan', 'frying-pan': 'pan', wok: 'pan', casserole: 'pot', 'slow-cooker': 'pot', plate: 'dish', tray: 'tin', 'baking-tray': 'tin', 'food-processor': 'blender'
};
const kitType = (v: unknown) => (Object.hasOwn(KIT_TYPES, slug(text(v))) ? KIT_TYPES[slug(text(v))] : '');

/** The pans, from what each step says it uses. uses: step id → the model's note for that step. */
function normaliseKit(rawItems: unknown, used: Map<string, unknown>): Kit | undefined {
	const items = new Map<string, KitItem>();
	const add = (id: string, type: string, name: string) => {
		const names = [...items.values()].filter(i => i.type === type).map(i => slug(i.name));
		const free = freeId(slug(name), names);
		items.set(id, { id, type: type as KitItem['type'], name: free === slug(name) ? name : free.replace(/-/g, ' ') });
	};
	for (const item of objects(rawItems)) {
		const id = text(item.id) ? slug(text(item.id)) : '';
		const type = kitType(item.type);
		if (id && type && !items.has(id)) add(id, type, text(item.name) || type);
	}
	const uses: Kit['uses'] = {};
	const holds: NonNullable<Kit['holds']> = {};
	for (const [step, raw] of used) {
		const entries = isObject(raw) ? Object.entries(raw) : texts(Array.isArray(raw) ? raw : []).map(id => [id, null] as const);
		for (const [key, inside] of entries) {
			const id = slug(key);
			// Often the oven: used, but forgotten in the list
			if (!items.has(id) && kitType(id)) add(id, kitType(id), kitType(id));
			if (!items.has(id) || uses[step]?.includes(id)) continue;
			(uses[step] ??= []).push(id);
			if (typeof inside === 'string') (holds[step] ??= {})[id] = inside.trim();
		}
	}
	const seen = new Set(Object.values(uses).flat());
	const kept = [...items.values()].filter(i => seen.has(i.id));
	return kept.length ? { items: kept, uses, holds } : undefined;
}

// An ingredient written as plain words ("mix the flour and yeast") would never show its
// amount, so its first plain mention becomes a token.
function tokenisePlainMentions(steps: Step[], ingredients: Ingredient[]) {
	const used = usedIds(steps);
	for (const ingredient of ingredients.filter(i => !used.has(i.id))) {
		const name = ingredient.name.toLowerCase().replace(/[,(].*$/, '').trim();
		const last = name.split(' ').pop()!;
		const shared = ingredients.some(i => i !== ingredient && i.name.toLowerCase().includes(last));
		const names = [name, ...(shared || last.length < 3 ? [] : [last])];
		const pattern = new RegExp(`(\\d\\S*\\s+)?(?<![\\p{L}{-])(?:${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}}-])`, 'iu');
		for (const step of steps) {
			const at = step.instructions!.findIndex(t => pattern.test(t.replace(/\{[^}]*\}/g, m => ' '.repeat(m.length))));
			if (at < 0) continue;
			const text = step.instructions![at];
			const m = pattern.exec(text.replace(/\{[^}]*\}/g, x => ' '.repeat(x.length)))!;
			const start = m.index + (m[1]?.length ?? 0);
			step.instructions![at] = `${text.slice(0, start)}{${ingredient.id}}${text.slice(m.index + m[0].length)}`;
			// "Crush 2 garlic cloves" already states how much, so only the name is needed
			step.refs!.push({ ingredientId: ingredient.id, name: ingredient.name, qty: m[1] ? '' : ingredient.qty });
			let done = false;
			mapRows(step.rows ?? [], t => {
				const found = done ? null : pattern.exec(t.replace(/\{[^}]*\}/g, x => ' '.repeat(x.length)));
				if (!found) return t;
				done = true;
				return `${t.slice(0, found.index + (found[1]?.length ?? 0))}{${ingredient.id}}${t.slice(found.index + found[0].length)}`;
			});
			break;
		}
	}
}

const usedIds = (steps: Step[]) => new Set(steps.flatMap(s => (s.refs ?? []).flatMap(r => [r.ingredientId, r.of])));

// "Add the chopped onions" must say how many. If an item is only used once, all of it goes in.
function fillPreparedAmounts(steps: Step[], ingredients: Ingredient[]) {
	const uses = new Map<string, StepRef[]>();
	for (const step of steps) for (const ref of step.refs ?? []) {
		if (ref.mix && ref.of) uses.set(ref.ingredientId!, [...(uses.get(ref.ingredientId!) ?? []), ref]);
	}
	for (const [ref, ...others] of uses.values()) {
		const whole = ingredients.find(i => i.id === ref.of);
		if (!others.length && !ref.qty && whole) ref.qty = whole.qty;
	}
}

const CUTS = 'crush|chop|slice|mince|grate|cut|dice|halve|quarter|bash';
const PEELED = /^(?:(?:red|white|brown|large|small|banana)\s+)*(?:garlic(?:\s+cloves?)?|onions?|shallots?|ginger|root ginger|fresh ginger)$/i;

// A novice does exactly what the step says, so nobody should be told to crush garlic in its skin
function addPeeling(steps: Step[], ingredients: Ingredient[], source: string) {
	if (/unpeeled|skins? on|in (?:its|their) skins?/i.test(source)) return;
	for (const ingredient of ingredients) {
		// Whole bulbs are halved and roasted in their skin
		if (!PEELED.test(ingredient.name.trim()) || /bulb|head/i.test(ingredient.qty)) continue;
		const token = `{${ingredient.id}}`;
		const own = steps.flatMap(s => s.rows ?? []).filter(r => r.left === token);
		const first = own.find(r => r.lines.some(t => new RegExp(`^(?:\\w+ly\\s+)?(?:${CUTS})\\b`, 'i').test(t)));
		if (first && !own.some(r => r.lines.some(t => /peel/i.test(t)))) first.lines.unshift('peel');
		if (steps.some(s => s.instructions!.some(t => t.includes(token) && /peel/i.test(t)))) continue;
		const cut = new RegExp(`^((?:\\w+ly\\s+)?)(${CUTS})(\\s+(?:the\\s+)?(?:\\d+\\s+)?)\\{${escaped(ingredient.id)}\\}`, 'i');
		for (const step of steps) {
			const at = step.instructions!.findIndex(t => cut.test(t));
			if (at < 0) continue;
			const text = step.instructions![at];
			step.instructions![at] = `Peel and ${text[0].toLowerCase()}${text.slice(1)}`;
			break;
		}
	}
}

const HERBS = /^(?:(?:flat[- ]leaf|curly)\s+)?(?:parsley|coriander|basil|mint|dill|chives?|tarragon|thyme|rosemary|oregano|sage|marjoram)(?:\s+(?:leaves|sprigs?))?$/i;

// "Parsley" alone leaves the shopper guessing, but how it is prepared gives it away
function nameHerbs(ingredients: Ingredient[], steps: Step[], source: string) {
	for (const herb of ingredients) {
		if (!HERBS.test(herb.name.trim())) continue;
		const plain = herb.name.trim().replace(/\s+(?:leaves|sprigs?)$/i, '');
		const dried = new RegExp(`\\bdried\\s+${plain}\\b`, 'i').test(source);
		const fresh = /bunch|sprig|leaves|handful|chopped/i.test(`${herb.qty} ${herb.name}`) || steps.some(s => s.instructions!.some(t =>
			t.includes(`{${herb.id}}`) && /\b(?:wash|rinse|chop|tear|pick|strip)\b/i.test(t)));
		if (dried !== fresh) herb.name = `${dried ? 'dried' : 'fresh'} ${herb.name.trim().toLowerCase()}`;
	}
}

const PUTTING = /^(?:add|mix|stir|put|pour|rub|toss|combine|whisk|mash|blitz|blend|season|fold|fry|melt|heat)(?:\s+(?:in|on|together))?$/i;
const WAITING = /^(?:simmer|boil|bake|roast|rest|cool|cook|chill|reheat|microwave)$/i;
// "Roll" beside "into 12 balls": the line only makes sense after its label
const CONTINUES = /^(?:in|into|on|onto|with|between|over|to|for|at|until|from|the|a|an|and)\b/i;

/**
 * The left is what the cook is focused on, never an action (rules 1 to 3 in docs/cook-screen/README.md).
 * An action there moves to the right, and the pan takes its place. One pan keeps one name.
 */
function focusLabels(steps: Step[], kit: Kit | undefined) {
	const names = new Map<string, string>();
	const panOf = (step: Step, row?: StepRow) => {
		const used = (kit?.uses[step.id] ?? []).map(id => kit!.items.find(i => i.id === id)!);
		// A label such as "Large pan" can only mean the one pan in this step
		if (row) {
			const same = used.filter(i => new RegExp(`\\b${i.type}$`, 'i').test(row.left));
			return same.length === 1 ? same[0] : undefined;
		}
		return used[0];
	};
	for (const step of steps) for (const row of step.rows ?? []) {
		const pan = panOf(step, row);
		if (!pan) continue;
		if (names.has(pan.id)) row.left = names.get(pan.id)!;
		else names.set(pan.id, row.left);
	}
	for (const step of steps) {
		if (!step.rows) continue;
		for (const row of step.rows) {
			const action = row.left.toLowerCase();
			const adding = PUTTING.test(action) && ONLY_TOKEN.test(row.lines[0] ?? '');
			if (!adding && !(WAITING.test(action) && row.lines.length && !row.lines.some(t => CONTINUES.test(t)))) continue;
			const pan = panOf(step);
			const inOven = pan?.type === 'oven' || pan?.type === 'microwave';
			// A bowl that ends up empty is where the food came from. When in doubt the label stays: that is only a slip of style
			const emptied = !!pan && kit!.holds?.[step.id]?.[pan.id] === '';
			const food = row.timer && row.timer.name !== step.goal && row.timer.name !== 'Timer' ? row.timer.name : undefined;
			const focus = !pan || emptied || (inOven && adding) ? undefined : inOven ? food : names.get(pan.id) ?? pan.type;
			if (!focus) continue;
			row.left = focus[0].toUpperCase() + focus.slice(1);
			if (adding) {
				if (row.lines.filter(t => ONLY_TOKEN.test(t)).length === 1) row.lines[0] = `${action} ${row.lines[0]}`;
				else row.lines.unshift(action);
			} else if (!new RegExp(`\\b${action}`, 'i').test([...row.lines, row.until ?? ''].join(' ')) && /^(?:simmer|bake|roast|rest|cool|chill)$/.test(action)) row.lines.push(action);
		}
		// Two labels that turn out to be the same pan are one
		step.rows = step.rows.reduce<StepRow[]>((out, row) => {
			const last = out.at(-1);
			if (last && last.left === row.left && !ONLY_TOKEN.test(row.left) && !last.timer && !last.until && !last.tip && !last.then) out[out.length - 1] = { ...row, lines: [...last.lines, ...row.lines] };
			else out.push(row);
			return out;
		}, []);
	}
}

const DIFFICULTIES = ['easy', 'medium', 'involved'];

export function normaliseRecipe(raw: Raw, source = ''): Recipe {
	const ingredients: Ingredient[] = objects(isObject(raw.ingredients) ? raw.ingredients.standard : raw.ingredients)
		.filter(i => text(i.name) || text(i.id))
		.map(i => ({
			id: text(i.id) || slug(text(i.name)), name: text(i.name) || text(i.id).replace(/-/g, ' '), qty: text(i.qty), essential: i.essential !== false,
			...(text(i.substitute) ? { substitute: text(i.substitute) } : {}), ...(text(i.note) ? { note: text(i.note) } : {})
		}));
	const rawSteps = objects(isObject(raw.steps) ? raw.steps.standard : raw.steps);
	const converted = rawSteps.map((s, i) => ({ step: normaliseStep(s, i, ingredients), kit: s.kit })).filter(s => s.step.instructions!.length);
	const steps = converted.map(s => s.step);
	uniqueIds(steps);
	const kit = normaliseKit(raw.kit, new Map(converted.map(s => [s.step.id, s.kit])));
	tokenisePlainMentions(steps, ingredients);
	addPeeling(steps, ingredients, source);
	fillPreparedAmounts(steps, ingredients);
	fillFirstAmounts(steps, ingredients);
	markPrepared(steps);
	dropIncompleteRows(steps);
	focusLabels(steps, kit);
	nameHerbs(ingredients, steps, source);
	const title = text(raw.title) || 'Untitled recipe';
	return {
		id: slug(title),
		title,
		subtitle: text(raw.subtitle),
		tags: Array.isArray(raw.tags) ? raw.tags.map(t => String(t).toLowerCase()) : [],
		difficulty: (DIFFICULTIES.includes(text(raw.difficulty)) ? raw.difficulty : 'medium') as Recipe['difficulty'],
		serves: Math.round(toNumber(raw.serves, 4)),
		totalMins: Math.round(toNumber(raw.totalMins, 0)),
		// The screens expect ingredients per level; imported recipes have just one
		ingredients: { simple: ingredients, standard: ingredients, premium: ingredients },
		steps: { standard: checkWaits(checkDuring(steps)) },
		...(kit ? { kit } : {})
	} as unknown as Recipe;
}

/** Two recipes called "Lasagne" must not overwrite each other. */
export function freeId(id: string, taken: Iterable<string>): string {
	const used = new Set(taken);
	if (!used.has(id)) return id;
	let n = 2;
	while (used.has(`${id}-${n}`)) n++;
	return `${id}-${n}`;
}

/** Shopping-list ingredients that no step ever uses. */
export function unusedIngredients(recipe: Recipe): Ingredient[] {
	const used = usedIds(recipe.steps?.standard ?? []);
	return (recipe.ingredients?.standard ?? []).filter(i => !used.has(i.id));
}
