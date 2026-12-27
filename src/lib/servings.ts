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
	return `${count && scaleQty(count, m)}${text.slice(count.length).replace(ANY_AMOUNT, a => scaleQty(a, m))}`.replace(/\ba pinch (?!of\b)/, 'a pinch of ');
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
		steps[level] = own.map(step => ({
			...step,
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
