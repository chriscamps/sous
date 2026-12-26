import type { Recipe, Step } from './recipes.js';

// The pans, dishes and oven a recipe uses, for the bar at the bottom of the cook view. Each keeps
// its place for the whole recipe and lights up on the steps that use it, so it is clear when the
// cook is back at the same pan.

export type KitType = 'pan' | 'dish' | 'oven';
/** The name is what the pan is for ("filling"), so it stays true from the first step to the last. */
export interface KitItem { id: string; type: KitType; name: string }
/** uses: step id → the kit in that step, starting with the one its timer belongs to. */
export interface Kit { items: KitItem[]; uses: Record<string, string[]> }

// Trial: written by hand for one recipe. Later the importer can write this for every recipe.
const BY_HAND: Record<string, Kit> = {
	'chicken-leek-and-parsley-pie': {
		items: [
			{ id: 'stock-pan', type: 'pan', name: 'chicken' },
			{ id: 'filling-pan', type: 'pan', name: 'filling' },
			{ id: 'pie-dish', type: 'dish', name: 'pie' },
			{ id: 'oven', type: 'oven', name: 'oven' }
		],
		uses: {
			'fill-pan': ['stock-pan'],
			'add-flavourings': ['stock-pan'],
			'simmer-chicken': ['stock-pan'],
			'check-chicken': ['stock-pan'],
			'cool-chicken': ['stock-pan'],
			'strip-chicken': ['stock-pan', 'pie-dish'],
			'cook-leeks': ['filling-pan'],
			'heat-oven': ['oven'],
			'add-flour': ['filling-pan'],
			'make-sauce': ['filling-pan'],
			'season-sauce': ['filling-pan'],
			'fill-dish': ['filling-pan', 'pie-dish'],
			'cover-pie': ['pie-dish'],
			'decorate-pie': ['pie-dish'],
			'glaze-pie': ['pie-dish'],
			'bake-hot': ['oven', 'pie-dish'],
			'bake-lower': ['oven']
		}
	}
};

/** Null when there is none, or when the recipe was imported again and its steps have changed. */
export function kitFor(recipe: Pick<Recipe, 'id'> | undefined, steps: Pick<Step, 'id'>[]): Kit | null {
	const kit = recipe && Object.hasOwn(BY_HAND, recipe.id) ? BY_HAND[recipe.id] : null;
	if (!kit) return null;
	const ids = new Set(steps.map(s => s.id));
	return Object.keys(kit.uses).every(id => ids.has(id)) ? kit : null;
}

/** A name is only worth showing when there are two of a kind to tell apart. */
export const needsName = (kit: Kit, item: KitItem) => kit.items.filter(i => i.type === item.type).length > 1;

/** Which running timer sits under each item: the one that ends first. */
export function timersByItem<T extends { recipeId: string; stepId: string; endsAt: number }>(kit: Kit, recipeId: string, list: T[]): Map<string, T> {
	const out = new Map<string, T>();
	for (const timer of [...list].sort((a, b) => a.endsAt - b.endsAt)) {
		const item = timer.recipeId === recipeId ? kit.uses[timer.stepId]?.[0] : undefined;
		if (item && !out.has(item)) out.set(item, timer);
	}
	return out;
}
