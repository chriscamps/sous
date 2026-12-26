import type { Ingredient, Recipe, Step, StepRef } from '../recipes.js';

// Tidies the converted recipe so that a slip by the model never reaches the cook as a
// blank pill, a raw {token} or a broken timer.

export const slug = (s: string) =>
	s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'recipe';

const toNumber = (v: unknown, fallback: number) => {
	const n = typeof v === 'number' ? v : parseFloat(String(v));
	return Number.isFinite(n) && n > 0 ? n : fallback;
};

function normaliseStep(step: Step, i: number, ingredients: Ingredient[]): Step {
	const refs: StepRef[] = (step.refs ?? []).filter(r => r?.ingredientId).map(r => ({ ...r, name: r.name || r.ingredientId!, qty: r.qty ?? '' }));
	const instructions = (step.instructions ?? (step.text ? [step.text] : [])).filter(t => typeof t === 'string' && t.trim()).map(text =>
		text.replace(/\{([^}]+)\}/g, (_, id: string) => {
			if (refs.some(r => r.ingredientId === id)) return `{${id}}`;
			const ingredient = ingredients.find(x => x.id === id);
			if (ingredient) {
				// The amount for this step is unknown, so show the name alone rather than guess
				refs.push({ ingredientId: id, name: ingredient.name, qty: '', inline: ingredient.name.toLowerCase() });
				return `{${id}}`;
			}
			return id.replace(/^mix-/, '').replace(/-/g, ' ');
		})
	);
	const { timer, ...rest } = step;
	const seconds = typeof timer === 'number' && timer > 0 ? Math.round(timer) : undefined;
	return { ...rest, id: slug(step.id ?? `step-${i + 1}`), instructions, refs, ...(seconds ? { timer: seconds } : {}) };
}

export function normaliseRecipe(raw: Record<string, unknown>): Recipe {
	const given = raw.ingredients as Ingredient[] | { standard: Ingredient[] };
	const ingredients = (Array.isArray(given) ? given : given?.standard ?? []).map(i => ({ ...i, qty: i.qty ?? '', essential: i.essential !== false }));
	const steps = ((raw.steps as { standard?: Step[] })?.standard ?? []).map((s, i) => normaliseStep(s, i, ingredients)).filter(s => s.instructions!.length);
	const title = String(raw.title ?? 'Untitled recipe');
	return {
		...(raw as unknown as Recipe),
		id: slug(title),
		title,
		subtitle: String(raw.subtitle ?? ''),
		tags: Array.isArray(raw.tags) ? raw.tags.map(t => String(t).toLowerCase()) : [],
		serves: Math.round(toNumber(raw.serves, 4)),
		totalMins: Math.round(toNumber(raw.totalMins, 0)),
		// The screens expect ingredients per level; imported recipes have just one
		ingredients: { simple: ingredients, standard: ingredients, premium: ingredients },
		steps: { standard: steps } as Recipe['steps']
	};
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
	const used = new Set((recipe.steps?.standard ?? []).flatMap(s => (s.refs ?? []).flatMap(r => [r.ingredientId, r.of])));
	return (recipe.ingredients?.standard ?? []).filter(i => !used.has(i.id));
}
