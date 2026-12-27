import { scaleQty } from './scale.ts';
import type { Ingredient, Recipe, Step } from './recipes.js';

const AMOUNT = '(?:\\d+(?:\\.\\d+)?\\s?[¼½¾⅓⅔]|\\d+\\/\\d+|[¼½¾⅓⅔]|\\d+(?:\\.\\d+)?)';
const MEASURE = `${AMOUNT}\\s?(?:(?:heaped|level|rounded)\\s+)?(?:kg|g|ml|l|tbsp|tsp|tablespoons?|teaspoons?)\\b`;
const TINS = `(?:${AMOUNT}\\s*[×x]\\s*)?${AMOUNT}\\s?(?:(?:g|ml)\\s+)?(?:can|tin|jar|pack|packet|carton)s?\\b`;
const ANY_AMOUNT = new RegExp(`(?<![\\d.,/–-])(?:${TINS}|${MEASURE})`, 'gi');
const YOU_NEED = new RegExp(`\\b((?:measure(?:\\s+out)?|you need)\\s+)(${MEASURE})`, 'gi');
const COUNT = /^(\d+(?:\.\d+)?)(?:\s+(cloves?|sticks?|sprigs?|slices?|rashers?))?$/i;

const scaleSwap = (text: string, m: number) =>
	/^\d+\s+(?!(?:heaped|level|rounded|kg|g|ml|l|tbsp|tsp|tablespoons?|teaspoons?|cans?|tins?|jars?|packs?|packets?|cartons?|[×x])\b|[×x/\d])\p{L}/iu.test(text)
		? scaleQty(text, m)
		: text.replace(ANY_AMOUNT, a => scaleQty(a, m));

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
			instructions: step.instructions?.map(t => t.replace(YOU_NEED, (_, lead: string, amount: string) => lead + scaleQty(amount, m))),
			refs: step.refs?.map(ref => {
				const whole = list.find(i => i.id === ref.ingredientId);
				const qty = ref.qty?.trim();
				if (!whole || !qty || ref.mix) return ref;
				// "1 large" in a step is the "1 large (about 2kg)" on the list, and only the weight can shrink
				const same = qty === whole.qty.trim() || whole.qty.trim().startsWith(`${qty} (`);
				return same ? { ...ref, qty: totals.get(whole.id)! } : ref;
			})
		}));
	}
	return { ...recipe, ingredients, ...(steps ? { steps } : {}) };
}
