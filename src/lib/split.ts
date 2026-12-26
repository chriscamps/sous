import type { Recipe, Step, StepRef } from './recipes.js';

// Longest text (as the cook sees it) before a step or a single instruction is split.
const MAX_STEP = 220;
const MAX_INSTRUCTION = 130;
const MIN_CLAUSE = 25; // never split off a fragment shorter than this

const VERBS =
	'add|allow|arrange|bake|baste|beat|blend|blitz|boil|bring|brown|brush|carve|chill|chop|coat|combine|continue|cook|cool|cover|crush|cut|dice|discard|divide|drain|drizzle|dust|finish|flip|fold|fry|garnish|grate|grill|heat|keep|knead|lay|leave|let|lift|lower|mash|melt|mix|pat|peel|place|poach|pour|press|push|put|reduce|remove|repeat|rest|return|rinse|roast|roll|rub|scatter|scrape|sear|season|serve|set|sieve|simmer|skim|slice|slide|smooth|soak|spoon|spread|sprinkle|squeeze|steam|stir|strain|stuff|taste|tie|tip|top|toss|transfer|trim|tuck|turn|warm|wash|whisk|wipe|wrap';
const CLAUSE = new RegExp(`(?:;\\s+(?:then\\s+)?|,?\\s+(?:and\\s+)?then\\s+|,\\s+and\\s+)(?=(?:\\w+ly\\s+)?(?:${VERBS})\\b)`, 'gi');
const SUBORDINATE = /^(?:if|when|once|while|after|before|as|until)\b/i;

function shownLength(text: string, refs: StepRef[]): number {
	return text.replace(/\{([^}]+)\}/g, (_, id) => {
		const ref = refs.find(r => r.ingredientId === id);
		return ref ? (ref.inline ?? `${ref.qty} ${ref.name}`.trim()) : id;
	}).length;
}

function splitClauses(sentence: string): string[] {
	// "If it browns too fast, then cover it" must stay whole
	if (SUBORDINATE.test(sentence)) return [sentence];
	const parts: string[] = [];
	let start = 0;
	for (const m of sentence.matchAll(CLAUSE)) {
		const end = m.index + m[0].length;
		const before = sentence.slice(start, m.index);
		const insideBrackets = before.split('(').length !== before.split(')').length;
		if (insideBrackets || before.length < MIN_CLAUSE || sentence.length - end < MIN_CLAUSE) continue;
		parts.push(before);
		start = end;
	}
	parts.push(sentence.slice(start));
	return parts.map((p, i) => {
		const text = p.trim();
		const capital = text.charAt(0).toUpperCase() + text.slice(1);
		return i < parts.length - 1 ? `${capital}.` : capital;
	});
}

function splitInstruction(text: string, refs: StepRef[]): string[] {
	if (shownLength(text, refs) <= MAX_INSTRUCTION) return [text];
	return text
		.split(/(?<=[.!?])\s+(?=[A-Z{])/)
		.flatMap(s => (shownLength(s, refs) > MAX_INSTRUCTION ? splitClauses(s) : [s]));
}

const tokenIds = (texts: string[]) => new Set(texts.flatMap(t => [...t.matchAll(/\{([^}]+)\}/g)].map(m => m[1])));

// The part of a split step that a timer belongs to: the one stating that time, else the last.
function timerPart(groups: string[][], seconds: number): number {
	const mins = seconds / 60;
	const stated = groups.findIndex(g => {
		const text = g.join(' ');
		return new RegExp(`\\b${mins}\\s*(?:-\\s*)?min`, 'i').test(text)
			|| new RegExp(`\\b${mins / 60}\\s*(?:-\\s*)?h(?:ou)?rs?\\b`, 'i').test(text);
	});
	return stated >= 0 ? stated : groups.length - 1;
}

export function splitStep(step: Step): Step[] {
	const refs = step.refs ?? [];
	// Adaptations point at instructions by index, so those steps are left as written
	if (!step.instructions?.length || step.adaptations?.length) return [step];

	const total = step.instructions.reduce((n, t) => n + shownLength(t, refs), 0);
	const lines = step.instructions.flatMap(t => splitInstruction(t, refs));
	if (total <= MAX_STEP) return [{ ...step, instructions: lines }];

	const groups: string[][] = [];
	let size = 0;
	for (const line of lines) {
		const n = shownLength(line, refs);
		if (!groups.length || size + n > MAX_STEP) { groups.push([line]); size = n; }
		else { groups[groups.length - 1].push(line); size += n; }
	}
	if (groups.length === 1) return [{ ...step, instructions: lines }];

	const used = tokenIds(lines);
	const timerAt = step.timer ? timerPart(groups, step.timer) : -1;
	const seen = new Set<string>();
	return groups.map((instructions, i) => {
		const ids = tokenIds(instructions);
		const partRefs = refs
			.filter(r => (r.ingredientId && used.has(r.ingredientId) ? ids.has(r.ingredientId) : i === 0))
			// Amounts show only the first time, so nobody adds the butter twice
			.map(r => (r.ingredientId && seen.has(r.ingredientId) ? { ...r, qty: '', inline: r.name.toLowerCase() } : r));
		ids.forEach(id => seen.add(id));
		return {
			...step,
			id: i === 0 ? step.id : `${step.id}-${i + 1}`,
			instructions,
			refs: partRefs,
			timer: i === timerAt ? step.timer : undefined,
			note: i === 0 ? step.note : undefined // early, in case it is a warning
		};
	});
}

// Timers and the saved place find a step by its id, so two steps must never share one
function uniqueIds(steps: Step[]): Step[] {
	const seen = new Set<string>();
	return steps.map((step, i) => {
		const id = step.id && !seen.has(step.id) ? step.id : `${step.id ?? 'step'}-n${i + 1}`;
		seen.add(id);
		return id === step.id ? step : { ...step, id };
	});
}

/** Returns the recipe with over-long steps split up. The stored recipe is not changed. */
export function splitLongSteps(recipe: Recipe): Recipe {
	if (!recipe.steps) return recipe;
	const steps = Object.fromEntries(
		Object.entries(recipe.steps).map(([level, list]) => [level, uniqueIds((list as Step[]).flatMap(splitStep))])
	) as unknown as Recipe['steps'];
	return { ...recipe, steps };
}
