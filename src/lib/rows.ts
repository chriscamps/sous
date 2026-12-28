import { BY_HAND, type HandRecipe, type HandStep } from './rows-by-hand.ts';
import { kitFor, type Kit } from './kit.ts';
import { stepGroups, listRow, foodLines } from './list.ts';
import { amountAndName, scaleQty } from './scale.ts';
import { tidyTimer } from './times.ts';
import { sentences, shortTimes, tokenize, type Status, type Token } from './tokens.ts';
import { cookingOrder } from './waits.ts';
import type { Ingredient, Recipe, RowBody, Step, StepAdaptation, StepRef, StepRow, StepTimer } from './recipes.js';

// Everything the two-column cook screen shows, worked out before it is drawn.
// Rules: docs/cook-screen/README.md

/** new = pick it up now, prepared = made ready in an earlier step, plain = only mentioned again. */
export type Tone = 'new' | 'prepared' | 'plain' | 'swap' | 'gap';
export type Bit = { text: string; tone?: Tone };
export type Part =
	| { kind: 'line'; bits: Bit[] }
	| { kind: 'until'; text: string }
	| { kind: 'tip'; text: string; optional: boolean }
	| { kind: 'timer'; timer: StepTimer };
export interface ShownRow { left: Bit[]; parts: Part[] }

export interface Band { stepId: string; timer: StepTimer; left?: number; title: string; doneTitle: string; hint?: string }

export interface Shown {
	id: string;
	from: string[]; // the stored steps in it
	section?: string;
	during?: string;
	rows: ShownRow[];
	band?: Band;
	optional: boolean;
	joined: boolean; // carries straight on from the step before
	wait: string; // its length on the timeline, when there is nothing to do but wait
	refs: StepRef[];
	removed: Set<string>;
}

export interface Choices {
	servings?: number; // how many times the written amount
	status?: (ref: StepRef) => Status;
	applies?: (adaptation: StepAdaptation) => boolean;
	essentialsOnly?: boolean;
}

type CookStep = Omit<Step, 'waitFor'> & {
	from: string[];
	as?: Record<string, string>;
	joined?: boolean;
	wait?: string;
	check?: string; // when to start checking a smaller joint
	waitFor?: NonNullable<Step['waitFor']> & { title?: string };
};

const tokensIn = (step: HandStep) => step.rows.flatMap(r => [r.left, ...bodies(r).flatMap(b => b.lines)]).flatMap(t => [...t.matchAll(/\{([^#=}][^}]*)\}/g)].map(m => m[1]));

function bodies(body: RowBody): RowBody[] {
	return body.then ? [body, ...bodies(body.then)] : [body];
}
const timersIn = (rows: StepRow[] = []) => rows.flatMap(bodies).flatMap(b => (b.timer ? [b.timer] : []));
const longest = (timers: StepTimer[]) => timers.reduce<StepTimer | undefined>((a, b) => (a && a.seconds >= b.seconds ? a : b), undefined);

/** The hand-written version, unless the recipe was imported again and its steps are not the same ones. */
export function handFor(recipe: Pick<Recipe, 'id' | 'steps'> | undefined, level: string): HandRecipe | null {
	const hand = recipe && Object.hasOwn(BY_HAND, recipe.id) ? BY_HAND[recipe.id] : null;
	const steps = recipe?.steps?.[hand?.level ?? 'standard'] ?? [];
	if (!hand || (level !== hand.level && recipe?.steps?.[level as 'standard']) || steps.some(s => s.rows)) return null;
	const byId = new Map(steps.map(s => [s.id, s]));
	const ids = hand.steps.flatMap(s => s.from);
	if (ids.length !== steps.length || !ids.every(id => byId.has(id))) return null;
	const known = hand.steps.every(s => tokensIn(s).every(id => s.from.some(from => byId.get(from)!.refs?.some(r => r.ingredientId === id))));
	return known ? hand : null;
}

function fromHand(hand: HandRecipe, stored: Step[]): CookStep[] {
	const byId = new Map(stored.map(s => [s.id, s]));
	return hand.steps.map(({ from, essential, use: _, ...step }) => {
		const own = from.map(id => byId.get(id)!);
		const nudged = own.find(s => s.nudge);
		const check = own.flatMap(s => s.instructions ?? []).find(t => /^Start checking the /.test(t));
		return {
			...step,
			id: handId(from, stored),
			from,
			essential: essential ?? own.some(s => s.essential !== false),
			refs: own.flatMap(s => s.refs ?? []),
			adaptations: own.flatMap(s => s.adaptations ?? []),
			...(nudged ? { nudge: nudged.nudge } : {}),
			...(check ? { check } : {})
		};
	});
}

/** Named after the stored step that has the timer, so a timer or a saved place is found in either look. */
function handId(from: string[], stored: Step[]): string {
	const own = from.map(id => stored.find(s => s.id === id)!);
	return own.reduce((a, b) => ((b.timer ?? 0) > (a.timer ?? 0) ? b : a)).id;
}

function handKit(hand: HandRecipe, stored: Step[]): Kit {
	const uses: Kit['uses'] = {};
	const holds: NonNullable<Kit['holds']> = {};
	for (const step of hand.steps) {
		if (!step.use) continue;
		const id = handId(step.from, stored);
		uses[id] = Object.keys(step.use);
		holds[id] = Object.fromEntries(Object.entries(step.use).filter((e): e is [string, string] => e[1] !== 0));
	}
	return { items: hand.kit, uses, holds };
}

const PREPARING = /\b(?:peel|cut|chop|slice|dice|crush|mince|grate|zest|juice|squeeze|wash|trim|halve|quarter|drain|pick|tear|blitz|soft|soften|melt|toast|rinse|soak|shred|deseed|core)\b/i;

const isPrep = (step: CookStep) => (step.section ? /^prep(?:aration)?$/i.test(step.section.trim()) : step.action === 'prep');

/** Ingredients made ready in an earlier step, even where the recipe's own data does not say so. */
function preparedBefore(steps: CookStep[]): Set<string>[] {
	const ready = new Set<string>();
	return steps.map(step => {
		const before = new Set(ready);
		const said = [...(step.instructions ?? []), step.text ?? '', ...(step.rows ?? []).flatMap(bodies).flatMap(b => [...b.lines, b.until ?? ''])].join(' ');
		if (isPrep(step) && PREPARING.test(said)) for (const r of step.refs ?? []) if (r.ingredientId) ready.add(r.of ?? r.ingredientId);
		return before;
	});
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const labelFor = (...args: Parameters<typeof written>) => written(...args).replace(/(\d)-(?=\d)/g, '$1–');

function written(ref: StepRef, as: string | undefined, ingredients: Map<string, Ingredient>, m: number): string {
	const whole = ingredients.get(ref.of ?? ref.ingredientId ?? '');
	if (as?.startsWith('# ')) return amountAndName(ref.qty, as.slice(2), m);
	if (as?.startsWith('@ ')) return amountAndName(whole?.qty ?? ref.qty, as.slice(2), m);
	if (as) return as;
	const { amount, name } = listRow(ref, ingredients.get(ref.of ?? '')?.name, m);
	if (amount === 'to taste') return `${name}, to taste`;
	return amount === 'all' ? `all the ${name}` : `${amount} ${name}`.trim();
}

const ALONE = /^\{([^#=}][^}]*)\}$/;

export function cookScreen(recipe: Recipe, level: string, choices: Choices = {}): { steps: Shown[]; kit: Kit | null } {
	const { servings: m = 1, status = () => 'ok' as const, applies = () => false, essentialsOnly = false } = choices;
	const stored = recipe.steps?.[level as 'standard'] ?? recipe.steps?.standard ?? [];
	const hand = handFor(recipe, level);
	const ordered = cookingOrder(recipe.id, stored);
	const all: CookStep[] = hand ? fromHand(hand, stored) : ordered.map(s => ({ ...s, from: [s.id] }));
	const kit = hand ? handKit(hand, stored) : kitFor(recipe, ordered);
	const ingredients = new Map((recipe.ingredients?.[level as 'standard'] ?? recipe.ingredients?.standard ?? []).map(i => [i.id, i]));
	const everyRef = all.flatMap(s => s.refs ?? []);
	const ready = preparedBefore(all);

	const build = (step: CookStep, at: number): Shown => {
		const fired = (step.adaptations ?? []).filter(applies);
		const removed = new Set(fired.flatMap(a => a.removeRefs ?? []));
		const refs = (step.refs ?? []).map(ref => {
			const qty = fired.map(a => a.adjustRefs?.[ref.ingredientId ?? '']).find(Boolean);
			return qty ? { ...ref, qty, inline: undefined } : ref;
		});
		const refFor = (id: string) => {
			const same = refs.filter(r => r.ingredientId === id);
			return same.find(r => r.qty.trim()) ?? same[0];
		};
		const isGone = (ref: StepRef) => removed.has(ref.ingredientId ?? '') || removed.has(ref.of ?? '');
		const label = (ref: StepRef) => labelFor(ref, step.as?.[ref.ingredientId ?? ''], ingredients, m);
		const bit = (ref: StepRef): Bit => {
			const state = status(ref);
			const counts = !ref.ingredientId?.endsWith('--part2') && (!!ref.qty.trim() || (!!ref.mix && !ref.inline) || !!step.as?.[ref.ingredientId ?? '']);
			const tone = state === 'missing-gap' ? 'gap' : state === 'missing-sub' ? 'swap'
				: !counts ? 'plain'
				: ref.mix || ref.of || ready[at].has(ref.ingredientId ?? '') ? 'prepared' : 'new';
			return { text: label(ref), tone };
		};

		const amountOf = (id: string) => {
			const ref = refFor(id) ?? everyRef.find(r => r.ingredientId === id && r.qty.trim());
			return ref ? scaleQty(ref.qty, m, ref.name) : '';
		};
		const bitsOf = (line: string): Bit[] => shortTimes(line).split(/(\{[^}]+\})/).filter(Boolean).flatMap((part): Bit[] => {
			const token = part.match(/^\{([#=]?)([^}]+)\}$/);
			if (!token) return [{ text: part }];
			if (token[1] === '=') return [{ text: scaleQty(token[2], m) }];
			if (token[1] === '#') return [{ text: amountOf(token[2]) }];
			const ref = refFor(token[2]);
			return !ref ? [{ text: token[2].replace(/^mix-/, '').replace(/-/g, ' ') }] : isGone(ref) ? [] : [bit(ref)];
		});
		const goneAlone = (line: string) => {
			const ref = refFor(line.match(ALONE)?.[1] ?? '');
			return !!ref && isGone(ref);
		};

		const partsOf = (body: RowBody): Part[] => {
			const parts: Part[] = body.lines
				.filter(line => !(essentialsOnly && line.startsWith('~')) && !goneAlone(line))
				.map(line => ({ kind: 'line', bits: bitsOf(line.replace(/^~/, '')) }));
			if (body.until) parts.push({ kind: 'until', text: /^(?:if|when|once|until)\b/i.test(body.until) ? body.until : `until ${body.until}` });
			const optional = /^optional:\s*/i;
			if (body.tip && !(essentialsOnly && optional.test(body.tip))) parts.push({ kind: 'tip', text: body.tip.replace(optional, ''), optional: optional.test(body.tip) });
			if (body.timer) parts.push({ kind: 'timer', timer: body.timer });
			return body.then ? [...parts, ...partsOf(body.then)] : parts;
		};

		const rows: ShownRow[] = step.rows?.length
			? step.rows.filter(r => !goneAlone(r.left)).map(r => {
				const left = bitsOf(r.left);
				if (left.length === 1 && !left[0].tone) left[0].text = capital(left[0].text);
				return { left: left.filter(b => b.tone || b.text.trim()), parts: partsOf(r) };
			}).filter(r => r.parts.length)
			: plainRows(step, refs, removed, { label, status, bit });

		// A smaller joint needs checking sooner than the timer says
		if (step.nudge) {
			const main = longest(rows.flatMap(r => r.parts).flatMap(p => (p.kind === 'timer' ? [p.timer] : [])));
			const { after, text, sign } = step.nudge;
			const reminder = { after, text: sign ? `${text}. ${sign}` : text };
			for (const r of rows) r.parts = r.parts.map(p => (p.kind === 'timer' && p.timer === main ? { ...p, timer: { ...p.timer, reminders: [...(p.timer.reminders ?? []), reminder] } } : p));
		}
		const tip = step.rows ? step.check : step.note;
		if (tip && rows.length) insertTip(rows, shortTimes(tip));

		return {
			id: step.id, from: step.from, section: step.section, during: step.during, rows, refs, removed,
			optional: !!step.optional, joined: !!step.joined, wait: step.wait ?? ''
		};
	};

	const visible = all.map((step, at) => ({ step, at })).filter(({ step }) => {
		if (essentialsOnly && step.essential === false) return false;
		// Nothing to prepare when none of it is there
		return !(isPrep(step) && step.refs?.length && step.refs.every(ref => status(ref) === 'missing-gap'));
	});

	const steps: Shown[] = [];
	let hands = false; // the step before also leaves hands too dirty to touch the phone
	for (const { step, at } of visible) {
		const shown = build(step, at);
		if (!shown.rows.length) continue;
		const from = step.waitFor && steps.find(s => !s.band && (s.id === step.waitFor!.id || s.from.includes(step.waitFor!.id)));
		const timer = from && longest(from.rows.flatMap(r => r.parts).flatMap(p => (p.kind === 'timer' ? [p.timer] : [])));
		if (from && timer) steps.push(bandFor(step.waitFor!, from, timer, steps.at(-1)!, shown));
		const dirty = !!step.dirtyHands && !step.rows;
		const last = steps.at(-1);
		const size = (s: Shown) => s.rows.reduce((n, r) => n + r.parts.length, 0);
		if (dirty && hands && last && !last.band && size(last) + size(shown) <= 8) {
			last.rows.push(...shown.rows);
			last.from.push(...shown.from);
			last.refs.push(...shown.refs);
		} else steps.push(shown);
		hands = dirty;
	}
	// A long timer with nothing to do meanwhile takes a narrow place on the timeline
	steps.forEach((step, i) => {
		if (step.wait || step.band || hand) return;
		const main = longest(step.rows.flatMap(r => r.parts).flatMap(p => (p.kind === 'timer' ? [p.timer] : [])));
		const meanwhile = steps.slice(i + 1).some(s => s.during === step.id || s.band?.stepId === step.id);
		if (main && main.seconds >= 15 * 60 && !meanwhile) step.wait = shortDuration(main.seconds);
	});
	return { steps, kit };
}

/** Beside the food it is about, before any timer. */
function insertTip(rows: ShownRow[], text: string) {
	const parts = (rows.find(r => r.parts.some(p => p.kind === 'timer')) ?? rows.at(-1)!).parts;
	const at = parts.findIndex(p => p.kind === 'timer');
	parts.splice(at < 0 ? parts.length : at, 0, { kind: 'tip', text, optional: false });
}

function bandFor(wait: NonNullable<CookStep['waitFor']>, from: Shown, timer: StepTimer, before: Shown, next: Shown): Band & Shown {
	const food = timer.name ? timer.name.toLowerCase() : 'timer';
	const band: Band = {
		stepId: from.id, timer,
		...(wait.left ? { left: wait.left } : {}),
		title: wait.title ?? (wait.left ? `Wait until the ${food} timer shows ${shortDuration(wait.left)}` : `Wait for the ${food}`),
		doneTitle: wait.ready ?? (wait.left ? 'Time for the next step' : `${timer.name || 'The'} timer finished`),
		...(wait.hint ? { hint: wait.hint } : {})
	};
	const section = before.id === from.id && /^while\b/i.test(next.section ?? '') ? next.section : before.section;
	return { ...band, id: `wait-${next.id}`, from: [], section, during: next.during ?? before.during, rows: [], band, optional: false, joined: false, wait: 'wait', refs: [], removed: new Set() };
}

export function shortDuration(seconds: number): string {
	const h = Math.floor(seconds / 3600);
	const min = Math.round((seconds % 3600) / 60);
	return !h ? `${min}m` : min ? `${h}h${String(min).padStart(2, '0')}` : `${h} hr`;
}

const lower = (s: string) => s.trimStart().replace(/^\p{Lu}(?=\p{Ll}|\s)/u, c => c.toLowerCase());

/** A step with no rows of its own, in the same two columns. Its label is only ever a word or a goal the recipe already has. */
function plainRows(step: CookStep, refs: StepRef[], removed: Set<string>, reading: { label: (r: StepRef) => string; status: (r: StepRef) => Status; bit: (r: StepRef) => Bit }): ShownRow[] {
	const rows: ShownRow[] = [];
	const adapted = step.instructions ?? (step.text ? [step.text] : []);
	const toBits = (tokens: Token[]): Bit[] => tokens.flatMap((t): Bit[] => (t.type === 'text' ? [{ text: t.value }] : t.removed ? [] : [reading.bit(t.ref)]));
	const asLine = (tokens: Token[]): Part => {
		const bits = toBits(tokens);
		if (bits[0] && !bits[0].tone) bits[0].text = lower(bits[0].text);
		const end = bits.at(-1);
		if (end && !end.tone) end.text = end.text.replace(/[\s.;,:]+$/, '');
		if (!bits[0]?.tone && /^optional:/i.test(bits[0]?.text ?? '')) {
			return { kind: 'tip', text: lower(bits.map(b => b.text).join('').replace(/^optional:\s*/i, '')), optional: true };
		}
		return { kind: 'line', bits: bits.filter(b => b.text) };
	};
	const put = (left: Bit[], parts: Part[]) => rows.push({ left, parts });
	const carryOn = (parts: Part[]) => {
		if (rows.length) rows.at(-1)!.parts.push(...parts);
		else put(step.goal ? [{ text: step.goal }] : [], parts);
	};

	const lines = adapted.flatMap(sentences).map(text => tokenize(text, refs, removed, reading));
	for (const group of stepGroups(lines, ref => ref.name)) {
		if (group.kind === 'food') {
			put([reading.bit(group.food!)], group.lines.map(asLine));
		} else if (group.kind === 'action') {
			const heading = toBits(group.heading);
			const words = heading.map(b => b.text).join('').replace(/[\s:]+$/, '');
			const foods = group.rows.map(t => asLine([t]));
			if (heading.every(b => !b.tone) && words.length <= 14) put([{ text: capital(words) }], foods);
			else {
				if (heading.at(-1) && !heading.at(-1)!.tone) heading.at(-1)!.text = heading.at(-1)!.text.replace(/[\s:]+$/, ':');
				if (heading[0] && !heading[0].tone) heading[0].text = lower(heading[0].text);
				carryOn([{ kind: 'line', bits: heading }, ...foods]);
			}
		} else if (group.kind === 'thing' && group.title) {
			put([{ text: group.title }], group.lines.map(asLine));
		} else {
			for (const sentence of group.sentences.length ? group.sentences : group.lines) {
				const first = sentence.find(t => t.type === 'ref' && !t.removed);
				const food = first?.type === 'ref' ? first.ref : undefined;
				const several = sentence.filter(t => t.type === 'ref' && !t.removed && reading.bit(t.ref).tone !== 'plain').length > 1;
				const own = food && !several && reading.bit(food).tone !== 'plain' ? foodLines(sentence, food, food.name) : null;
				if (own) put([reading.bit(food!)], own.map(asLine));
				else carryOn([asLine(sentence)]);
			}
		}
	}
	if (step.timer && !rows.length) put(step.goal ? [{ text: step.goal }] : [], []);
	if (step.timer) rows.at(-1)!.parts.push({ kind: 'timer', timer: { id: step.id, seconds: tidyTimer(step.timer), name: step.timerName ?? step.goal ?? capital(refs.find(r => r.qty.trim())?.name ?? 'Timer') } });
	return rows;
}
