import type { Ingredient, Recipe, Step, StepRef } from '../recipes.js';
import { checkDuring } from '../waits.ts';

// Tidies the converted recipe so that a slip by the model never reaches the cook as a
// blank pill, a raw {token} or a broken timer.

export const slug = (s: string) =>
	s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'recipe';

const toNumber = (v: unknown, fallback: number) => {
	const n = typeof v === 'number' ? v : parseFloat(String(v));
	return Number.isFinite(n) && n > 0 ? n : fallback;
};

// "8-10 minutes" should ring at 8, so the cook checks before it is overdone
function earliest(seconds: number, text: string): number {
	for (const [, from, to, unit] of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)[\s-]*(min|h(?:ou)?r)/gi)) {
		const size = /^m/i.test(unit) ? 60 : 3600;
		if (seconds > +from * size && seconds <= +to * size) return Math.round(+from * size);
	}
	return seconds;
}

function normaliseStep(step: Step, i: number, ingredients: Ingredient[]): Step {
	const refs: StepRef[] = (step.refs ?? []).filter(r => r?.ingredientId).map(r => ({ ...r, name: r.name || r.ingredientId!, qty: r.qty ?? '' }));
	const instructions = (step.instructions ?? (step.text ? [step.text] : [])).filter(t => typeof t === 'string' && t.trim()).map(text =>
		text.replace(/\{+\s*([^{}]+?)\s*\}+([a-z]+)?/g, (_, id: string, joined?: string) => {
			// "{salt}ed water" is a word, not an ingredient to add
			if (joined) return `${(refs.find(r => r.ingredientId === id)?.name ?? id).toLowerCase()}${joined}`;
			if (refs.some(r => r.ingredientId === id)) return `{${id}}`;
			// Made-up ids such as {inline-chicken} still name a real ingredient
			const bare = id.replace(/^(?:inline|repeat|mix)-/, '');
			const ingredient = ingredients.find(x => x.id === id || x.id === bare);
			if (ingredient && refs.some(r => r.ingredientId === ingredient.id)) return `{${ingredient.id}}`;
			if (ingredient) {
				// The amount for this step is unknown, so show the name alone rather than guess
				refs.push({ ingredientId: ingredient.id, name: ingredient.name, qty: '', inline: ingredient.name.toLowerCase() });
				return `{${ingredient.id}}`;
			}
			console.warn('Unknown token in step', step.id, id);
			return bare.replace(/-/g, ' ');
		}).trim()
	);
	const { timer, ...rest } = step;
	const seconds = typeof timer === 'number' && timer > 0 ? earliest(Math.round(timer), instructions.join(' ')) : undefined;
	return { ...rest, id: slug(step.id ?? `step-${i + 1}`), instructions, refs, ...(step.during ? { during: slug(String(step.during)) } : {}), ...(seconds ? { timer: seconds } : {}) };
}

// An ingredient written as plain words ("mix the flour and yeast") would never show its
// amount, so its first plain mention becomes a token.
function tokenisePlainMentions(steps: Step[], ingredients: Ingredient[]) {
	const used = usedIds(steps);
	for (const ingredient of ingredients.filter(i => !used.has(i.id))) {
		const name = ingredient.name.toLowerCase().replace(/[,(].*$/, '').trim();
		const last = name.split(' ').pop()!;
		const shared = ingredients.some(i => i !== ingredient && i.name.toLowerCase().includes(last));
		const names = [name, ...(shared || last.length < 3 ? [] : [last])];
		const pattern = new RegExp(`(\\d\\S*\\s+)?(?<![\\p{L}{-])(?:${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}}-])`, 'iu');
		for (const step of steps) {
			const at = step.instructions!.findIndex(t => pattern.test(t.replace(/\{[^}]*\}/g, m => ' '.repeat(m.length))));
			if (at < 0) continue;
			const text = step.instructions![at];
			const m = pattern.exec(text.replace(/\{[^}]*\}/g, x => ' '.repeat(x.length)))!;
			const start = m.index + (m[1]?.length ?? 0);
			step.instructions![at] = `${text.slice(0, start)}{${ingredient.id}}${text.slice(m.index + m[0].length)}`;
			// "Crush 2 garlic cloves" already states how much, so only the name is needed
			step.refs!.push({ ingredientId: ingredient.id, name: ingredient.name, qty: m[1] ? '' : ingredient.qty });
			break;
		}
	}
}

const usedIds = (steps: Step[]) => new Set(steps.flatMap(s => (s.refs ?? []).flatMap(r => [r.ingredientId, r.of])));

// "Add the chopped onions" must say how many. If an item is only used once, all of it goes in.
function fillPreparedAmounts(steps: Step[], ingredients: Ingredient[]) {
	const uses = new Map<string, StepRef[]>();
	for (const step of steps) for (const ref of step.refs ?? []) {
		if (ref.mix && ref.of) uses.set(ref.ingredientId!, [...(uses.get(ref.ingredientId!) ?? []), ref]);
	}
	for (const [ref, ...others] of uses.values()) {
		const whole = ingredients.find(i => i.id === ref.of);
		if (!others.length && !ref.qty && whole) ref.qty = whole.qty;
	}
}

const CUTS = 'crush|chop|slice|mince|grate|cut|dice|halve|quarter|bash';
const PEELED = /^(?:(?:red|white|brown|large|small|banana)\s+)*(?:garlic(?:\s+cloves?)?|onions?|shallots?|ginger|root ginger|fresh ginger)$/i;

// A novice does exactly what the step says, so nobody should be told to crush garlic in its skin
function addPeeling(steps: Step[], ingredients: Ingredient[], source: string) {
	if (/unpeeled|skins? on|in (?:its|their) skins?/i.test(source)) return;
	for (const ingredient of ingredients) {
		// Whole bulbs are halved and roasted in their skin
		if (!PEELED.test(ingredient.name.trim()) || /bulb|head/i.test(ingredient.qty)) continue;
		const token = `{${ingredient.id}}`;
		if (steps.some(s => s.instructions!.some(t => t.includes(token) && /peel/i.test(t)))) continue;
		const cut = new RegExp(`^((?:\\w+ly\\s+)?)(${CUTS})(\\s+(?:the\\s+)?(?:\\d+\\s+)?)\\{${ingredient.id}\\}`, 'i');
		for (const step of steps) {
			const at = step.instructions!.findIndex(t => cut.test(t));
			if (at < 0) continue;
			const text = step.instructions![at];
			step.instructions![at] = `Peel and ${text[0].toLowerCase()}${text.slice(1)}`;
			break;
		}
	}
}

const HERBS = /^(?:(?:flat[- ]leaf|curly)\s+)?(?:parsley|coriander|basil|mint|dill|chives?|tarragon|thyme|rosemary|oregano|sage|marjoram)(?:\s+(?:leaves|sprigs?))?$/i;

// "Parsley" alone leaves the shopper guessing, but how it is prepared gives it away
function nameHerbs(ingredients: Ingredient[], steps: Step[], source: string) {
	for (const herb of ingredients) {
		if (!HERBS.test(herb.name.trim())) continue;
		const plain = herb.name.trim().replace(/\s+(?:leaves|sprigs?)$/i, '');
		const dried = new RegExp(`\\bdried\\s+${plain}\\b`, 'i').test(source);
		const fresh = /bunch|sprig|leaves|handful|chopped/i.test(`${herb.qty} ${herb.name}`) || steps.some(s => s.instructions!.some(t =>
			t.includes(`{${herb.id}}`) && /\b(?:wash|rinse|chop|tear|pick|strip)\b/i.test(t)));
		if (dried !== fresh) herb.name = `${dried ? 'dried' : 'fresh'} ${herb.name.trim().toLowerCase()}`;
	}
}

export function normaliseRecipe(raw: Record<string, unknown>, source = ''): Recipe {
	const given = raw.ingredients as Ingredient[] | { standard: Ingredient[] };
	const ingredients = (Array.isArray(given) ? given : given?.standard ?? []).map(i => ({ ...i, qty: i.qty ?? '', essential: i.essential !== false }));
	const steps = ((raw.steps as { standard?: Step[] })?.standard ?? []).map((s, i) => normaliseStep(s, i, ingredients)).filter(s => s.instructions!.length);
	tokenisePlainMentions(steps, ingredients);
	addPeeling(steps, ingredients, source);
	fillPreparedAmounts(steps, ingredients);
	nameHerbs(ingredients, steps, source);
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
		steps: { standard: checkDuring(steps) } as Recipe['steps']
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
	const used = usedIds(recipe.steps?.standard ?? []);
	return (recipe.ingredients?.standard ?? []).filter(i => !used.has(i.id));
}
