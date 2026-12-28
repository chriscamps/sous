import type { Recipe, Step } from './recipes.js';

// "Simmer for 1 hour, until the juices run clear" already says when the chicken is done. How to pierce
// the thigh, and what pink juices mean, is more to read an hour before anyone needs it.

const SENTENCE = /(?<=[.!?])\s+(?=[A-Z{])/;
const CLEAR = /\bjuices\b[^.]*\brun\s+clear\b/i;
// "until pierced thigh juices run clear", "until the juices run clear when the thigh is pierced"
const UNTIL_CLEAR = /\buntil\b(?:(?!\buntil\b)[^.,])*\bjuices\b[^.,]*\brun\s+clear\b(?:\s+(?:when|if|once)\b[^.,]*)?/i;
const HOW = /^(?:to check,?\s+|check\b|test\b|pierce\b|push\b|insert\b|stick\b|poke\b)[^.]*\b(?:pierc\w*|knife|skewer|juices)\b/i;
const ABOUT_JUICES = /\b(?:pierc\w*|juices)\b/i;

function once(step: Step): Step {
	const lines = (step.instructions ?? []).flatMap(t => t.split(SENTENCE));
	const at = lines.findIndex(t => UNTIL_CLEAR.test(t));
	// Only where the timed step itself keeps the sign, so the check is never lost.
	// Adaptations point at instructions by index, so those steps are left as written.
	if (!step.timer || at < 0 || step.adaptations?.length) return step;
	const instructions = lines
		.filter((t, i) => i === at || !HOW.test(t))
		.map(t => t.replace(UNTIL_CLEAR, 'until the juices run clear'));
	const note = step.note && ABOUT_JUICES.test(step.note) ? undefined : step.note;
	return instructions.some(t => CLEAR.test(t)) ? { ...step, instructions, note } : step;
}

/** Returns the recipe with the sign that meat is cooked said once. The stored recipe is not changed. */
export function sayCheckOnce(recipe: Recipe): Recipe {
	if (!recipe.steps) return recipe;
	const steps = Object.fromEntries(Object.entries(recipe.steps).map(([level, list]) => [level, (list as Step[]).map(once)])) as unknown as Recipe['steps'];
	return { ...recipe, steps };
}
