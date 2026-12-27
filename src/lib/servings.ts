import { scaleQty } from './scale.ts';
import type { Ingredient, Recipe, Step } from './recipes.js';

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

const CUT_SOME = /^((?:\w+ly\s+)?(?:cut|chop|slice|dice|grate|crush|halve|quarter|mince)\s+)(\d+)(?=\s+(?:into|in|for|finely|roughly|thinly)\b|,)/i;

// "Cut 1 into quarters. Finely chop the other." has to match the number of onions peeled
function scaleSharedCuts(step: Step, m: number): string[] | undefined {
	const [ref, ...others] = (step.refs ?? []).filter(r => !r.mix && COUNT.test(r.qty.trim()));
	const lines = step.instructions;
	if (!ref || others.length || !lines?.some(t => /\bthe (?:others?|rest)\b/i.test(t))) return lines;
	let shown = 0;
	return lines.map(text => {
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
	if (parts.length < 2 || counts.some(c => !c) || counts.reduce((n, c) => n + +c![1], 0) > +whole[1]) return ingredient.qty;
	const needed = parts.reduce((n, r) => n + shownCount(r.qty.trim(), m, ingredient.name), 0);
	if (needed <= shownCount(ingredient.qty.trim(), m, ingredient.name)) return ingredient.qty;
	// Written so that the screens, which multiply every amount, arrive at the number needed
	return `${+(needed / m).toFixed(4)}${whole[2] ? ` ${whole[2]}` : ''}`;
}

const JOINT = /\b(?:leg|shoulder|joint|loin|rib|brisket|belly|gammon|ham|topside|silverside|rump|sirloin|saddle|crown)\b|(?:^|\s)(?:chicken|turkey|duck|goose)$/i;
const POULTRY_OR_PORK = /chicken|turkey|duck|goose|pork|gammon|\bham\b/i;
const COOKED_BY = /\b(roast|bake|simmer|poach|braise|cook|boil)\b/i;
const MUCH_SMALLER = 0.7;

export interface JointWarning { step: number; text: string }

/** A 2kg leg of lamb and a 670g one cannot cook for the same time, so say when to start checking. */
export function jointWarnings(ingredients: Ingredient[], steps: Step[], m: number): JointWarning[] {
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
		let seconds = steps[at].timer!;
		for (const s of steps.slice(at + 1)) {
			if (has(s)) break;
			if (s.timer && new RegExp(`\\b${how}\\b`, 'i').test(text(s))) seconds += s.timer;
		}
		const pieces = /pieces$/.test(scaleQty(joint.qty, m, joint.name));
		const name = joint.name.trim().toLowerCase().replace(/^whole\s+/, '');
		// By weight alone, which is on the early side: checking too soon does no harm
		const minutes = Math.max(pieces ? 20 : 10, Math.floor((seconds / 60) * m / 5) * 5);
		if (minutes * 60 >= seconds) return [];
		const why = pieces ? `Pieces of ${name} cook faster than a whole one.` : `The ${name} is much smaller than in the recipe, so it will cook much faster.`;
		const sign = POULTRY_OR_PORK.test(name) ? ' Keep cooking until the juices run clear.' : '';
		return [{ step: at, text: `${why} Start checking after ${minutes} minutes.${sign}` }];
	});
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
		const warnings = jointWarnings(list, own, m);
		steps[level] = own.map((step, n) => ({
			...step,
			note: [...warnings.filter(w => w.step === n).map(w => w.text), step.note].filter(Boolean).join(' ') || undefined,
			instructions: scaleSharedCuts(step, m)?.map(t => t.replace(YOU_NEED, (_, lead: string, amount: string) => lead + scaleQty(amount, m))),
			refs: step.refs?.map(ref => {
				const whole = list.find(i => i.id === ref.ingredientId);
				const qty = ref.qty?.trim();
				if (!whole || !qty || ref.mix) return ref;
				// "1 large" in a step is the "1 large (about 2kg)" on the list, and only the weight can shrink
				const same = qty === whole.qty.trim() || (!/\d\s?(?:g|kg|ml|l)$/i.test(qty) && whole.qty.trim().startsWith(`${qty} (`));
				return same ? { ...ref, qty: totals.get(whole.id)! } : ref;
			})
		}));
	}
	return { ...recipe, ingredients, ...(steps ? { steps } : {}) };
}
