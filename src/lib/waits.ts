import type { Step } from './recipes.js';

// Which steps fit inside a long wait, such as cooking the leeks while the chicken simmers.
// Only what is certain is shown: a wrong "carry on" could ruin a dish.

const LONG_WAIT = 600;

type Change = { during: string; add?: string };

// By hand, like the equipment bar, for the pies imported before the importer worked this out
const BY_HAND: Record<string, { move: Record<string, Change>; before: Record<string, string> }> = {
	'chicken-leek-and-parsley-pie': {
		move: { 'cook-leeks': { during: 'simmer-chicken', add: 'After 10 minutes, take the pan off the heat.' } },
		before: { 'add-flour': 'Put the pan back on a low heat.' }
	},
	'chicken-leek-and-parsley-pie-2': {
		move: { 'melt-butter': { during: 'simmer-chicken' }, 'cook-leeks': { during: 'simmer-chicken', add: 'After 10 minutes, take the pan off the heat.' } },
		before: { 'cool-chicken': 'Turn off the heat.', 'add-flour': 'Put the pan back on a low heat.' }
	},
	'chicken-leek-and-parsley-pie-3': {
		move: { 'cook-leeks': { during: 'simmer-chicken', add: 'After 10 minutes, take the pan off the heat.' } },
		before: { 'cool-chicken': 'Turn off the heat.', 'add-flour': 'Put the pan back on a low heat.' }
	}
};

const isLong = (step: Step | undefined) => (step?.timer ?? 0) >= LONG_WAIT;
const firstLine = (step: Step | undefined) => step?.instructions?.[0] ?? step?.text ?? '';

function moveByHand(recipeId: string, steps: Step[]): Step[] {
	const hand = Object.hasOwn(BY_HAND, recipeId) ? BY_HAND[recipeId] : null;
	const ids = new Set(steps.map(s => s.id));
	if (!hand || steps.some(s => s.during)) return steps;
	const moves = Object.entries(hand.move);
	// Imported again since, so its steps have changed
	if (![...moves.flatMap(([id, m]) => [id, m.during]), ...Object.keys(hand.before)].every(id => ids.has(id))) return steps;
	return steps.flatMap(step => {
		if (hand.move[step.id]) return [];
		const line = hand.before[step.id];
		const kept = line ? { ...step, instructions: [line, ...(step.instructions ?? [])] } : step;
		const moved = moves.filter(([, m]) => m.during === step.id).map(([id, m]) => {
			const own = steps.find(s => s.id === id)!;
			return { ...own, during: m.during, instructions: [...(own.instructions ?? []), ...(m.add ? [m.add] : [])] };
		});
		return [kept, ...moved];
	});
}

const WAIT = /^wait (?:for the (.+?) timer to end|until the (.+?) timer shows (\d+) min(?:ute)?s?)\b\.?\s*/i;

// "Wait for the lamb timer to end." says that everything since that timer was done during it.
// The timer itself is shown there, so the sentence goes.
function readWaits(steps: Step[]): Step[] {
	const out = steps.map(s => ({ ...s }));
	out.forEach((step, at) => {
		const match = firstLine(step).match(WAIT);
		if (!match) return;
		const food = (match[1] ?? match[2]).toLowerCase();
		const from = out.findLastIndex((s, i) => i < at && !!s.timer && s.timerName?.toLowerCase() === food);
		if (from < 0) return;
		const wait = out[from];
		if (isLong(wait)) for (let j = from + 1; j < at; j++) out[j].during ??= wait.id;
		// Straight after its own step, that step's timer is still on the screen
		const [first, ...others] = step.instructions ?? [];
		const rest = [first?.replace(WAIT, ''), ...others].filter(Boolean) as string[];
		if (at === from + 1 || !rest.length) return;
		step.instructions = rest;
		step.waitFor = { id: wait.id, ...(match[3] ? { left: +match[3] * 60 } : {}) };
	});
	// After the last step done during a wait, the next one needs what was waiting
	out.forEach((step, i) => {
		const wait = out[i - 1]?.during;
		if (wait && step.during !== wait && step.id !== wait && !WAIT.test(firstLine(step))) step.waitFor ??= { id: wait };
	});
	return out;
}

/** The importer's own answer, kept only where it adds up: straight after the wait, and short enough to fit in it. */
export function checkDuring(steps: Step[]): Step[] {
	const out: Step[] = [];
	const room = new Map<string, number>();
	for (const { during, ...step } of steps) {
		const wait = during ? out.find(s => s.id === during) : undefined;
		const last = out.at(-1);
		const follows = !!wait && isLong(wait) && (last === wait || last!.during === wait.id);
		const left = wait ? (room.get(wait.id) ?? wait.timer!) - (step.timer ?? 0) : 0;
		if (follows && left >= 0) {
			room.set(wait.id, left);
			out.push({ ...step, during });
		} else out.push(step);
	}
	return out;
}

/** The steps in cooking order, with `during` on each one done inside a long wait and `waitFor` where the cook has to wait. */
export function cookingOrder(recipeId: string, steps: Step[]): Step[] {
	const ordered = readWaits(moveByHand(recipeId, steps));
	// A step moved forward would split its section in two on the progress line
	return ordered.map((step, i) => {
		if (!step.during || !step.section) return step;
		const wait = ordered.find(s => s.id === step.during);
		const end = ordered.findIndex((s, j) => j > i && s.section !== step.section);
		const split = end > 0 && ordered.slice(end).some(s => s.section === step.section);
		return split && wait?.section ? { ...step, section: wait.section } : step;
	});
}

const VERBS = /\b(simmer|roast|bake|rest|chill|marinate|soak|boil|poach|braise|prove|cool|freeze|stew|steam)\b/i;

/** "While the chicken simmers", as the heading of a step done during that wait. */
export function whileHeading(step: Step | undefined, steps: Step[]): string | null {
	const wait = step?.during ? steps.find(s => s.id === step.during) : undefined;
	if (!wait) return null;
	const food = wait.timerName?.toLowerCase();
	if (!food) return 'While you wait';
	const verb = (wait.goal?.match(VERBS) ?? (wait.instructions ?? []).join(' ').match(VERBS))?.[1].toLowerCase() ?? 'cook';
	return `While the ${food} ${/[^su]s$/.test(food) ? verb : /ch$/.test(verb) ? `${verb}es` : `${verb}s`}`;
}

