import { mattersMost } from './times.ts';
import type { Recipe, Step } from './recipes.js';

// The pans, dishes and oven a recipe uses, for the bar at the bottom of the cook view. Each keeps
// its place for the whole recipe and lights up on the steps that use it, so it is clear when the
// cook is back at the same pan.

/** A pot is tall, for boiling; a pan is the everyday one. Different shapes tell two apart without words. */
export type KitType = 'pot' | 'pan' | 'dish' | 'oven' | 'tin' | 'bowl' | 'board' | 'blender' | 'microwave';
/** The name is what the pan is for ("filling"), so it stays true from the first step to the last. */
export interface KitItem { id: string; type: KitType; name: string }
/** uses: step id → the kit in that step. The first is where the food ends up: it marks the step and holds its timer. A second is where the food comes from. */
export interface Kit {
	items: KitItem[];
	uses: Record<string, string[]>;
	/** holds: step id → what is in an item once that step is done. It stays true until a later step changes it. '' is empty. */
	holds?: Record<string, Record<string, string>>;
}

const PIE: KitItem[] = [
	{ id: 'stock-pan', type: 'pot', name: 'chicken' },
	{ id: 'filling-pan', type: 'pan', name: 'filling' },
	{ id: 'pie-dish', type: 'dish', name: 'pie' },
	{ id: 'oven', type: 'oven', name: 'oven' }
];

// Trial: written by hand for three imports of one pie. Later the importer can write this for every recipe.
const BY_HAND: Record<string, Kit> = {
	'chicken-leek-and-parsley-pie': {
		items: PIE,
		uses: {
			'fill-pan': ['stock-pan'],
			'add-flavourings': ['stock-pan'],
			'simmer-chicken': ['stock-pan'],
			'check-chicken': ['stock-pan'],
			'cool-chicken': ['stock-pan'],
			'strip-chicken': ['pie-dish', 'stock-pan'],
			'cook-leeks': ['filling-pan'],
			'heat-oven': ['oven'],
			'add-flour': ['filling-pan'],
			'make-sauce': ['filling-pan'],
			'season-sauce': ['filling-pan'],
			'fill-dish': ['pie-dish', 'filling-pan'],
			'cover-pie': ['pie-dish'],
			'decorate-pie': ['pie-dish'],
			'glaze-pie': ['pie-dish'],
			'bake-hot': ['oven', 'pie-dish'],
			'bake-lower': ['oven']
		},
		holds: {
			'fill-pan': { 'stock-pan': 'chicken, water' },
			'add-flavourings': { 'stock-pan': 'chicken, onion, carrot' },
			'strip-chicken': { 'stock-pan': 'stock', 'pie-dish': 'chicken' },
			'cook-leeks': { 'filling-pan': 'butter, leeks, onion' },
			'heat-oven': { oven: '220°C' },
			'add-flour': { 'filling-pan': 'leeks, onion, flour' },
			'make-sauce': { 'filling-pan': 'leek sauce' },
			'fill-dish': { 'filling-pan': '', 'pie-dish': 'chicken, sauce' },
			'cover-pie': { 'pie-dish': 'pie' },
			'bake-hot': { 'pie-dish': 'in the oven', oven: 'pie, 220°C' },
			'bake-lower': { oven: 'pie, 180°C' }
		}
	},
	'chicken-leek-and-parsley-pie-2': {
		items: PIE,
		uses: {
			'pan-chicken': ['stock-pan'],
			'add-flavourings': ['stock-pan'],
			'boil-chicken': ['stock-pan'],
			'simmer-chicken': ['stock-pan'],
			'cool-chicken': ['stock-pan'],
			'strip-chicken': ['pie-dish', 'stock-pan'],
			'melt-butter': ['filling-pan'],
			'cook-leeks': ['filling-pan'],
			'add-flour': ['filling-pan'],
			'add-liquid': ['filling-pan'],
			'season-sauce': ['filling-pan'],
			'combine-filling': ['pie-dish', 'filling-pan'],
			'heat-oven': ['oven'],
			'cover-pie': ['pie-dish'],
			'decorate-pie': ['pie-dish'],
			'glaze-pie': ['pie-dish'],
			'bake-hot': ['oven', 'pie-dish'],
			'bake-lower': ['oven']
		},
		holds: {
			'pan-chicken': { 'stock-pan': 'chicken, water' },
			'add-flavourings': { 'stock-pan': 'chicken, onion, carrot' },
			'strip-chicken': { 'stock-pan': 'stock', 'pie-dish': 'chicken' },
			'melt-butter': { 'filling-pan': 'butter' },
			'cook-leeks': { 'filling-pan': 'butter, leeks, onion' },
			'add-flour': { 'filling-pan': 'leeks, onion, flour' },
			'add-liquid': { 'filling-pan': 'leek sauce' },
			'combine-filling': { 'filling-pan': '', 'pie-dish': 'chicken, sauce' },
			'heat-oven': { oven: '220°C' },
			'cover-pie': { 'pie-dish': 'pie' },
			'bake-hot': { 'pie-dish': 'in the oven', oven: 'pie, 220°C' },
			'bake-lower': { oven: 'pie, 180°C' }
		}
	},
	'chicken-leek-and-parsley-pie-3': {
		items: PIE,
		uses: {
			'fill-pan': ['stock-pan'],
			'simmer-chicken': ['stock-pan'],
			'cool-chicken': ['stock-pan'],
			'strip-chicken': ['pie-dish', 'stock-pan'],
			'cook-leeks': ['filling-pan'],
			'add-flour': ['filling-pan'],
			'make-sauce': ['filling-pan'],
			'season-sauce': ['filling-pan'],
			'fill-dish': ['pie-dish', 'filling-pan'],
			'heat-oven': ['oven'],
			'cover-pie': ['pie-dish'],
			'decorate-pie': ['pie-dish'],
			'glaze-pie': ['pie-dish'],
			'bake-hot': ['oven', 'pie-dish'],
			'bake-lower': ['oven']
		},
		holds: {
			'fill-pan': { 'stock-pan': 'chicken, onion, carrot' },
			'strip-chicken': { 'stock-pan': 'stock', 'pie-dish': 'chicken' },
			'cook-leeks': { 'filling-pan': 'butter, leeks, onion' },
			'add-flour': { 'filling-pan': 'leeks, onion, flour' },
			'make-sauce': { 'filling-pan': 'leek sauce' },
			'fill-dish': { 'filling-pan': '', 'pie-dish': 'chicken, sauce' },
			'heat-oven': { oven: '220°C' },
			'cover-pie': { 'pie-dish': 'pie' },
			'bake-hot': { 'pie-dish': 'in the oven', oven: 'pie, 220°C' },
			'bake-lower': { oven: 'pie, 180°C' }
		}
	}
};

/** Null when there is none, or when the recipe was imported again and its steps have changed. */
export function kitFor(recipe: Pick<Recipe, 'id' | 'kit'> | undefined, steps: Pick<Step, 'id'>[]): Kit | null {
	const kit = recipe?.kit ?? (recipe && Object.hasOwn(BY_HAND, recipe.id) ? BY_HAND[recipe.id] : null);
	if (!kit?.items?.length || !kit.uses) return null;
	const ids = new Set(steps.map(s => s.id));
	return Object.keys(kit.uses).every(id => ids.has(id)) ? kit : null;
}

/** What it is for ("filling"), only when two share the same icon. Otherwise nothing: the icon is enough. */
export const labelOf = (kit: Kit, item: KitItem) => (kit.items.filter(i => i.type === item.type).length > 1 ? item.name : '');

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What to get out before starting, with the same icons as the cook view. The board is for the steps that use nothing else. */
export function equipment(kit: Kit, steps: Pick<Step, 'id' | 'action'>[]): { type: KitType; label: string }[] {
	const board = !kit.items.some(i => i.type === 'board') && steps.some(s => s.action === 'prep' && !kit.uses[s.id]);
	return [
		...(board ? [{ type: 'board' as const, label: 'Board' }] : []),
		...kit.items.map(i => ({ type: i.type, label: capital(`${labelOf(kit, i)} ${i.type}`.trim()) }))
	];
}

export interface Track { item: KitItem; cells: ('use' | 'hold' | 'free')[]; holds: string[] }

/** Each item's row in the lesson view: for every step shown, whether it is used, only holding something, or free, and what is in it. */
export function tracksOf(kit: Kit, shown: { id: string; waitingFor?: string }[]): Track[] {
	return kit.items.map(item => {
		let inside = '';
		const holds: string[] = [];
		const cells = shown.map(step => {
			const before = inside;
			// Waiting is only about where the food is, not what it came from
			const used = step.waitingFor ? kit.uses[step.waitingFor]?.[0] === item.id : !!kit.uses[step.id]?.includes(item.id);
			inside = kit.holds?.[step.id]?.[item.id] ?? inside;
			// The sauce is still in the pan on the step that pours it out
			holds.push(used ? inside || before : inside);
			return used ? 'use' as const : inside ? 'hold' as const : 'free' as const;
		});
		return { item, cells, holds };
	});
}

/** Which timer sits under each item: the one that matters most now. */
export function timersByItem<T extends { recipeId: string; stepId: string; endsAt: number }>(kit: Kit, recipeId: string, list: T[], now = Date.now()): Map<string, T> {
	const out = new Map<string, T>();
	for (const timer of [...list].sort(mattersMost(now))) {
		const item = timer.recipeId === recipeId ? kit.uses[timer.stepId]?.[0] : undefined;
		if (item && !out.has(item)) out.set(item, timer);
	}
	return out;
}
