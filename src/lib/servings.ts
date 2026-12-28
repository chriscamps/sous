import { scaleQty } from './scale.ts';
import type { Ingredient, Recipe, RowBody, Step, StepRow } from './recipes.js';

const AMOUNT = '(?:\\d+(?:\\.\\d+)?\\s?[¼½¾⅓⅔]|\\d+\\/\\d+|[¼½¾⅓⅔]|\\d+(?:\\.\\d+)?)';
const MEASURE = `${AMOUNT}\\s?(?:(?:heaped|level|rounded)\\s+)?(?:kg|g|ml|l|tbsp|tsp|tablespoons?|teaspoons?)\\b`;
const TINS = `(?:${AMOUNT}\\s*[×x]\\s*)?${AMOUNT}\\s?(?:(?:g|ml)\\s+)?(?:can|tin|jar|pack|packet|carton)s?\\b`;
const ANY_AMOUNT = new RegExp(`(?<![\\d.,/–-])(?:${TINS}|${MEASURE})`, 'gi');
const YOU_NEED = new RegExp(`\\b((?:measure(?:\\s+out)?|you need)\\s+)(${MEASURE})`, 'gi');
const COUNT = /^(\d+(?:\.\d+)?)(?:\s+(cloves?|sticks?|sprigs?|slices?|rashers?))?$/i;

const LEADING_COUNT = /^\d+\s+(?!(?:heaped|level|rounded|kg|g|ml|l|tbsp|tsp|tablespoons?|teaspoons?|cans?|tins?|jars?|packs?|packets?|cartons?|[×x])\b|[×x/\d])\p{L}.*?(?=\s+(?:and|plus|with|\+)\s|,|$)/iu;

function scaleSwap(text: string, m: number): string {
	const count = text.match(LEADING_COUNT)?.[0] ?? '';
	return `${count && scaleQty(count, m)}${text.slice(count.length).replace(ANY_AMOUNT, a => scaleQty(a, m))}`.replace(/\ba pinch (?!of\b)/g, 'a pinch of ');
}

/** The same changes for a step written in rows. */
function scaleRows(rows: StepRow[], step: Step, m: number, checks: JointCheck[]): StepRow[] {
	const scaled = <T extends RowBody>(body: T): T => ({
		...body,
		lines: (scaleSharedCuts({ ...step, instructions: body.lines }, m) ?? body.lines).map(t => scaleNeeds(t, m)),
		...(body.then ? { then: scaled(body.then) } : {})
	});
	const out = rows.map(scaled);
	const at = Math.max(0, out.findIndex(r => r.timer || r.then?.timer));
	return checks.length ? out.map((r, i) => (i === at ? { ...r, tip: [r.tip, ...checks.map(c => c.text)].filter(Boolean).join(' ') } : r)) : out;
}

const scaleNeeds = (text: string, m: number) => text.replace(YOU_NEED, (_, lead: string, amount: string) => lead + scaleQty(amount, m));

const CUT_SOME = /^((?:\w+ly\s+)?(?:cut|chop|slice|dice|grate|crush|halve|quarter|mince)\s+)(\d+)(?=\s+(?:into|in|for|finely|roughly|thinly)\b|,)/i;

// "Cut 1 into quarters. Finely chop the other." has to match the number of onions peeled
function scaleSharedCuts(step: Step, m: number): string[] | undefined {
	const [ref, ...others] = (step.refs ?? []).filter(r => !r.mix && COUNT.test(r.qty.trim()));
	const lines = step.instructions;
	if (!ref || others.length || !(lines?.some(t => /\bthe (?:others?|rest)\b/i.test(t)) || (lines?.filter(t => CUT_SOME.test(t)).length ?? 0) > 1)) return lines;
	let shown = 0;
	return lines!.map(text => {
		const cut = text.replace(CUT_SOME, (_, verb: string, n: string) => {
			shown = shownCount(n, m, ref.name);
			return `${verb}${shown === 0.5 ? 'half' : scaleQty(n, m, ref.name)}`;
		});
		return shown ? cut.replace(/\bthe others?\b(?! half)/i, shown === 0.5 ? 'the other half' : shown > 1 ? 'the rest' : '$&') : cut;
	});
}

const shownCount = (qty: string, m: number, name: string) => {
	const text = scaleQty(qty, m, name).match(/^(\d*)(½?)/)!;
	return Number(text[1] || 0) + (text[2] ? 0.5 : 0);
};

// Each part of the onions is rounded on its own, so "peel 1½" could be followed by using 1 and 1.
// The total becomes what the parts need.
function totalFor(ingredient: Ingredient, steps: Step[], m: number): string {
	const whole = ingredient.qty.trim().match(COUNT);
	if (!whole) return ingredient.qty;
	const parts = steps.flatMap(s => s.refs ?? []).filter(r => r.mix && r.of === ingredient.id && r.qty.trim() && !r.inline);
	const counts = parts.map(r => r.qty.trim().match(COUNT));
	const used = counts.reduce((n, c) => n + (c ? +c[1] : 0), 0);
	if (parts.length < 2 || counts.some(c => !c) || used > +whole[1]) return ingredient.qty;
	const needed = parts.reduce((n, r) => n + shownCount(r.qty.trim(), m, ingredient.name), 0);
	const shown = shownCount(ingredient.qty.trim(), m, ingredient.name);
	if (needed === shown || (needed < shown && used < +whole[1])) return ingredient.qty;
	// Written so that the screens, which multiply every amount, arrive at the number needed
	return `${+(needed / m).toFixed(4)}${whole[2] ? ` ${whole[2]}` : ''}`;
}

const JOINT = /\b(?:leg|shoulder|joint|loin|rib|brisket|belly|gammon|ham|topside|silverside|rump|sirloin|saddle|crown)\b|(?:^|\s)(?:chicken|turkey|duck|goose)$/i;
const POULTRY_OR_PORK = /chicken|turkey|duck|goose|pork|gammon|\bham\b/i;
const COOKED_BY = /\b(roast|bake|simmer|poach|braise|cook|boil)\b/i;
const MUCH_SMALLER = 0.7;

export interface JointCheck { step: number; after: string; text: string; nudge: string; sign?: string; minutes: number }

/** A 2kg leg of lamb and a 670g one cannot cook for the same time, so say when to start checking. */
export function jointChecks(ingredients: Ingredient[], steps: Step[], m: number): JointCheck[] {
	if (m > MUCH_SMALLER) return [];
	return ingredients.flatMap(joint => {
		const weight = joint.qty.match(/(\d+(?:\.\d+)?)\s?(kg|g)\b/i);
		const kg = weight ? parseFloat(weight[1]) / (/^g$/i.test(weight[2]) ? 1000 : 1) : 0;
		const whole = !/each|diced|cubed|minced?/i.test(`${joint.name} ${joint.qty}`) && !/^\s*(?:[2-9]|\d\d)\d*\s*(?:\(|large|medium|small)/i.test(joint.qty);
		if (kg < 1 || !whole || !JOINT.test(joint.name.trim())) return [];
		const has = (s: Step) => (s.refs ?? []).some(r => r.ingredientId === joint.id || r.of === joint.id);
		const text = (s: Step) => (s.instructions ?? []).join(' ');
		const start = steps.findIndex(has);
		if (start < 0 || steps.some(s => has(s) && /\b(?:cut|chop|dice)\b[^.]*\binto\b[^.]*\b(?:chunks|cubes|pieces|strips)\b/i.test(text(s)))) return [];
		const at = steps.findIndex((s, i) => i >= start && (s.timer ?? 0) >= 900 && COOKED_BY.test(text(s)) && (has(s) || !s.refs?.length));
		if (at < 0) return [];
		// "Roast for 40 minutes", then the potatoes go in and it roasts for 50 more: 90 altogether
		const how = text(steps[at]).match(COOKED_BY)![1].toLowerCase();
		const timed = [{ step: at, seconds: steps[at].timer! }];
		for (let i = at + 1; i < steps.length && !has(steps[i]); i++) {
			if (steps[i].timer && new RegExp(`\\b${how}\\b`, 'i').test(text(steps[i]))) timed.push({ step: i, seconds: steps[i].timer! });
		}
		const total = timed.reduce((n, t) => n + t.seconds, 0) / 60;
		const pieces = /pieces$/.test(scaleQty(joint.qty, m, joint.name));
		const name = joint.name.trim().toLowerCase().replace(/^(?:(?:whole|free-range|organic|bronze)\s+)+/, '');
		// By weight alone, which is on the early side: checking too soon does no harm
		let minutes = Math.max(pieces ? 20 : 10, Math.floor((total * m) / 5) * 5);
		if (minutes >= total) return [];
		// 60 minutes in is 20 minutes into the second roast, if the first one was 40
		let part = 0;
		while (minutes >= timed[part].seconds / 60 && part < timed.length - 1) minutes -= timed[part++].seconds / 60;
		const sign = POULTRY_OR_PORK.test(name) ? ' Keep cooking until the juices run clear.' : '';
		const when = minutes < 5 ? 'straight away' : `after ${Math.round(minutes)} minutes`;
		return [{ step: timed[part].step, after: how, minutes: Math.round(minutes), nudge: `Check the ${name}`, ...(sign ? { sign: 'The juices should run clear' } : {}), text: `Start checking the ${name}${pieces ? ' pieces' : ''} ${when}.${sign}` }];
	});
}

function addChecks(step: Step, lines: string[] | undefined, checks: JointCheck[]): string[] | undefined {
	if (!lines || !checks.length) return lines;
	const out = [...lines];
	for (const { after, text } of checks) {
		const at = out.findIndex(t => new RegExp(`\\b${after}\\b`, 'i').test(t) && /\d/.test(t));
		// Adaptations point at instructions by index, so there the check goes last
		out.splice(at < 0 || step.adaptations?.length ? out.length : at + 1, 0, text);
	}
	return out;
}

// One timer for the full time, which also says when to start checking
function nudgeFor(step: Step, checks: JointCheck[]): Pick<Step, 'nudge'> {
	const [first] = checks.filter(c => c.minutes >= 5 && c.minutes * 60 < (step.timer ?? 0)).sort((a, b) => a.minutes - b.minutes);
	return first ? { nudge: { after: first.minutes * 60, text: first.nudge, ...(first.sign ? { sign: first.sign } : {}) } } : {};
}

/** Gets a recipe ready to be shown for more or fewer people. The screens still multiply the amounts. */
export function forServings(recipe: Recipe, m: number): Recipe {
	if (m === 1 || !recipe.ingredients) return recipe;
	const levels = Object.keys(recipe.ingredients) as (keyof NonNullable<Recipe['ingredients']>)[];
	const ingredients = { ...recipe.ingredients };
	const steps = recipe.steps ? { ...recipe.steps } : undefined;
	for (const level of levels) {
		const list = recipe.ingredients[level];
		const own = recipe.steps?.[level] ?? recipe.steps?.standard ?? [];
		const totals = new Map(list.map(i => [i.id, totalFor(i, own, m)]));
		ingredients[level] = list.map(i => ({ ...i, qty: totals.get(i.id)!, ...(i.substitute ? { substitute: scaleSwap(i.substitute, m) } : {}) }));
		if (!steps?.[level]) continue;
		const checks = jointChecks(list, own, m);
		steps[level] = own.map((step, n) => {
			const nudge = nudgeFor(step, checks.filter(c => c.step === n));
			return {
				...step,
				...nudge,
				instructions: addChecks(step, scaleSharedCuts(step, m)?.map(t => scaleNeeds(t, m)), nudge.nudge ? [] : checks.filter(c => c.step === n)),
				...(step.rows ? { rows: scaleRows(step.rows, step, m, nudge.nudge ? [] : checks.filter(c => c.step === n)) } : {}),
				refs: step.refs?.map(ref => {
					const whole = list.find(i => i.id === ref.ingredientId);
					const qty = ref.qty?.trim();
					if (!whole || !qty || ref.mix) return ref;
					// "1 large" in a step is the "1 large (about 2kg)" on the list, and only the weight can shrink
					const same = qty === whole.qty.trim() || (!/\d\s?(?:g|kg|ml|l)$/i.test(qty) && whole.qty.trim().startsWith(`${qty} (`));
					return same ? { ...ref, qty: totals.get(whole.id)! } : ref;
				})
			};
		});
	}
	return { ...recipe, ingredients, ...(steps ? { steps } : {}) };
}
