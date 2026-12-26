import type { Recipe, Step, StepRef } from './recipes.js';

const nameOnly = (ref: StepRef): StepRef => ({ ...ref, qty: '', inline: ref.name.toLowerCase() });

/**
 * Shows an amount where something is added, and only the name when it is mentioned again.
 * Otherwise "Carve the 1.6kg chicken" or a second "200g butter" looks like more to add.
 */
export function hideRepeatedAmounts(recipe: Recipe): Recipe {
	const steps = recipe.steps?.standard;
	if (!steps) return recipe;
	const totals = new Map((recipe.ingredients?.standard ?? []).map(i => [i.id, i.qty.trim().toLowerCase()]));
	const added = new Set<string>(); // ids already added in full during cooking

	const standard = steps.map((step): Step => {
		// Taking butter out of the fridge in the first section is still preparation
		const isPrep = step.action === 'prep' || (!!step.section && steps.length > 1 && step.section === steps[0].section);
		const refs = (step.refs ?? []).map(ref => {
			const id = ref.ingredientId;
			const qty = ref.qty?.trim().toLowerCase();
			if (!id || !qty || ref.inline || /^(to|as|for)\b/.test(qty) || qty !== totals.get(ref.of ?? id)) return ref;
			if (added.has(id)) return nameOnly(ref);
			if (!isPrep) added.add(id);
			return ref;
		});
		// The same token twice in one step: the second becomes the name alone
		const seen = new Set<string>();
		const instructions = step.instructions?.map(text => text.replace(/\{([^}]+)\}/g, (token, id: string) => {
			const ref = refs.find(r => r.ingredientId === id);
			if (!ref || !seen.has(id)) { seen.add(id); return token; }
			const again = `${id}--again`;
			if (!refs.some(r => r.ingredientId === again)) refs.push({ ...nameOnly(ref), ingredientId: again, of: ref.of ?? id });
			return `{${again}}`;
		}));
		return { ...step, refs, ...(instructions ? { instructions } : {}) };
	});
	return { ...recipe, steps: { ...recipe.steps!, standard } };
}
