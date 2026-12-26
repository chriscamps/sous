import { amountAndName, scaleQty, PART, WHOLE_PART, DESCRIBING } from './scale.ts';
import type { StepRef } from './recipes.js';

// When one action uses several ingredients ("Stir in the curry powder and flour"), they are
// shown as a list, with the amounts in a column. This decides where the list is and what each row says.

export const LIST_FROM = 2;

type Tok = { type: 'text'; value: string } | { type: 'ref'; ref: StepRef; removed?: boolean };
export interface ListLayout<T> { before: T[]; rows: T[]; after: T[] }

const JOINER = /^\s*(?:,|and|,\s*and|&)?\s*(?:the\s+)?$/i;
const PLACE = /^\s*(?:together|in|into|inside|on|onto|to|over|under|around|with|from|out|off|between|among)\b/i;
// "Check the chicken and potatoes are hot": the ingredients belong to the sentence, not to a list
const CLAUSE = /^\s*(?:is|are|has|have|look|feel|run|reads?|start|turn|change)\b/i;
const CONDITION = /^\s*(?:check|wait|if|when|once|until|optional: if|make sure)\b/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const text = (value: string) => ({ type: 'text' as const, value });

/** Splits a sentence into its heading, its rows and anything left to say. Null if it has no long run. */
export function listLayout<T extends Tok>(all: T[]): ListLayout<T> | null {
	const tokens = all.filter(t => !(t.type === 'text' && !t.value) && !(t.type === 'ref' && t.removed));
	let best: [number, number, number] = [0, 0, 0]; // start, end, how many
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].type !== 'ref') continue;
		let end = i, count = 1;
		for (let j = i + 1; j < tokens.length; j++) {
			const t = tokens[j];
			if (t.type === 'ref') { end = j; count++; }
			else if (!JOINER.test(t.value)) break;
		}
		if (count > best[2]) best = [i, end, count];
		i = end;
	}
	if (best[2] < LIST_FROM) return null;

	const rows = tokens.slice(best[0], best[1] + 1).filter(t => t.type === 'ref');
	let before = tokens.slice(0, best[0]);
	let after = tokens.slice(best[1] + 1);
	const first = after[0];
	const afterText = first?.type === 'text' ? first.value : '';

	// Two foods mentioned again, with no amounts to read off, are clearer in the sentence
	const measured = rows.filter(t => t.type === 'ref' && t.ref.qty.trim() && !t.ref.inline).length;
	if (rows.length < 4 && !measured) return null;
	if (CLAUSE.test(afterText) || (before[0]?.type === 'text' && CONDITION.test(before[0].value))) return null;

	const lead = before.at(-1);
	if (lead?.type === 'text') before = [...before.slice(0, -1), text(lead.value.replace(/\s+(?:the|with the)?\s*$/i, m => (/with/i.test(m) ? ' with' : ''))) as T];

	// "Put [a, b, c, d] inside the turkey." reads better as "Put inside the turkey: a, b, c, d"
	const short = before.length === 1 && before[0].type === 'text' && words(before[0].value) <= 3;
	const ending = before.at(-1);
	const withLead: { value: string } | null = ending?.type === 'text' && /\swith\s*$/i.test(ending.value) ? ending : null;
	const rest = after.map(t => (t.type === 'text' ? t.value : 'x')).join('');
	const simple = !/,|\band\b|\buntil\b/i.test(rest);
	const adverb = /^\s*\p{L}+(?:\s\p{L}+)?\.?\s*$/u.test(rest) && !/^\s*until\b/i.test(rest); // "well", "very gently"
	if ((short || withLead) && simple && (PLACE.test(afterText) || adverb)) {
		const tail = [...after];
		const last = tail.at(-1)!;
		if (last.type === 'text') tail[tail.length - 1] = text(last.value.replace(/[.\s]+$/, '')) as T;
		// "Toss the carrots with [a, b] in a tin" becomes "Toss the carrots in a tin with: a, b"
		before = withLead
			? [...before.slice(0, -1), text(withLead.value.replace(/\s+with\s*$/i, '')) as T, ...tail, text(' with') as T]
			: [...before, ...tail];
		after = [];
	} else if (first?.type === 'text') {
		let cleaned = first.value.replace(/^[\s,.;]*(?:and\s+|then\s+)*/i, '').replace(/^together\b[\s,.]*/i, '');
		if (/^until\b/i.test(cleaned)) {
			// "Beat [list] together until smooth" becomes "Beat: list. Beat until smooth."
			const verb = before.at(-1)?.type === 'text' ? (before.at(-1) as { value: string }).value.trim().split(/\s+/).pop()! : '';
			cleaned = `${/^(beat|blend|blitz|combine|fold|mash|mix|stir|toss|whisk)$/i.test(verb) ? verb : 'mix'} ${cleaned}`;
		}
		after = [text(cleaned.charAt(0).toUpperCase() + cleaned.slice(1)) as T, ...after.slice(1)];
	}
	if (after.length === 1 && after[0].type === 'text' && !/\p{L}/u.test(after[0].value)) after = [];
	return { before: [...before, text(':') as T], rows, after };
}

export type Block<T> = { rows: null; tokens: T[] } | ({ rows: T[] } & Omit<ListLayout<T>, 'rows'>);

/** All the sentences of a step. "Add: a, b" straight after "Add: c, d" carries on the same list. */
export function stepBlocks<T extends Tok>(sentences: T[][]): Block<T>[] {
	const plain = (tokens: T[]) => tokens.map(t => (t.type === 'text' ? t.value : `{${t.ref.name}}`)).join('').toLowerCase();
	const out: Block<T>[] = [];
	for (const tokens of sentences) {
		const list = listLayout(tokens);
		const last = out.at(-1);
		if (list && last?.rows && !last.after.length && plain(last.before) === plain(list.before)) {
			last.rows.push(...list.rows);
			last.after = list.after;
		} else out.push(list ?? { rows: null, tokens });
	}
	return out;
}

const AS_PART: Record<string, string> = { zest: 'zest only', juice: 'juice only', piece: '', pieces: '' };

/** One row: the amount, and the name without repeating the amount's words. */
export function listRow(ref: StepRef, ofName: string | undefined, m: number): { amount: string; name: string } {
	const qty = ref.qty.trim();
	const name = (ref.inline && !ref.mix ? ref.inline : ref.name).toLowerCase();
	if (ref.mix && WHOLE_PART.test(name.split(' ').pop()!)) return { amount: 'all', name };
	if (/^to taste$/i.test(qty) || (!qty && /^(?:sea |black |white |ground )*(?:salt|pepper)$/.test(name))) return { amount: 'to taste', name };
	if (!qty || ref.inline) return { amount: '', name };
	if (/^(to|as|for)\b/i.test(qty)) return { amount: '', name };

	let shown = name;
	const part = name.split(' ').pop()!;
	// "2 lemons: lemon quarters" says lemon twice, so: "2: lemons, in quarters"
	if (ref.mix && ofName && PART.test(part) && !/\d\s?(?:g|kg|ml|l)$/i.test(qty)) {
		const how = AS_PART[part] ?? `in ${part}`;
		shown = `${ofName.replace(DESCRIBING, '').toLowerCase()}${how ? `, ${how}` : ''}`;
	}
	const unit = qty.split(' ').pop()!.toLowerCase();
	// "2 sticks: celery sticks"
	if (/^[a-z]{3,}$/.test(unit)) shown = shown.replace(new RegExp(`(\\S)\\s+${unit.replace(/s$/, '')}s?\\b`, 'i'), '$1');
	const whole = amountAndName(qty, shown, m);
	const amount = scaleQty(qty, m, shown).trim().replace(/\s+of$/i, '');
	if (whole.toLowerCase().startsWith(`${amount.toLowerCase()} `)) return { amount, name: whole.slice(amount.length + 1).replace(/^of\s+/i, '') };
	const split = whole.match(/^([\d½¼¾⅓⅔][\d½¼¾⅓⅔.–-]*)\s+(.+)$/);
	return split ? { amount: split[1], name: split[2] } : { amount, name: shown };
}

// TRIAL: the reverse of a list. When a step does several things to one ingredient, the
// ingredient is the heading and the actions are bullets:
//   4 leeks: trim, wash well, cut into 1cm pieces
export const ITEM_FIRST = true;

const VERBS = 'add|bake|bash|beat|boil|bring|chop|cook|cool|cover|crush|cut|dice|drain|dry|fry|grate|halve|keep|leave|mash|mince|pat|peel|place|pour|pull|put|quarter|remove|rest|rinse|roast|roll|scrub|season|shake|simmer|slice|soak|spread|squeeze|stir|strip|take|tear|toss|trim|turn|wash|wipe|zest';
const ACTION = new RegExp(`^(?:\\w+ly\\s+)?(?:${VERBS})(?:-\\w+)?(?:\\s+(?:off|out|up|and\\s+(?:${VERBS})))?\\s*(?:the\\s+)?$`, 'i');
const REST = /^\s*(?:$|[.,;]|(?:in|into|inside|on|onto|to|over|under|around|with|from|out|off|for|until|well|and|then|crossways|lengthways|\w+ly)\b)/i;
const NEXT_ACTION = new RegExp(`(?:,?\\s+and\\s+then|,?\\s+then|,?\\s+and)\\s+(?=(?:\\w+ly\\s+)?(?:${VERBS})\\b)`, 'i');

const foodOf = (ref: StepRef) => ref.of ?? ref.ingredientId ?? ref.name;

/** The ingredient and what to do with it, or null if the step is not all about one ingredient. */
export function itemLayout<T extends Tok>(sentences: T[][]): { item: StepRef; actions: T[][] } | null {
	const [head, ...others] = sentences.map(s => s.filter(t => !(t.type === 'text' && !t.value)));
	if (!ITEM_FIRST || !head) return null;
	const refs = sentences.flatMap(s => s.flatMap(t => (t.type === 'ref' ? [t.ref] : [])));
	const [first, food, tail, ...more] = head;
	if (first?.type !== 'text' || food?.type !== 'ref' || more.length || !ACTION.test(first.value)) return null;
	if (refs.some(r => foodOf(r) !== foodOf(food.ref))) return null;
	const after = tail?.type === 'text' ? tail.value : '';
	if (!REST.test(after)) return null;

	const opening = `${first.value.replace(/\s*(?:the\s+)?$/i, '')}${/^[\s.,;]/.test(after) || !after ? '' : ' '}${after}`;
	const actions = [
		...opening.split(NEXT_ACTION).map(part => [text(part) as T]),
		// "Dry the leeks" under a "leeks" heading is just "dry"
		...others.map(sentence => {
			const [lead, again, end] = sentence;
			if (lead?.type === 'text' && again?.type === 'ref' && !again.ref.qty.trim() && ACTION.test(lead.value) && sentence.length <= 3 && (!end || (end.type === 'text' && REST.test(end.value))))
				return [text(lead.value.replace(/\s*(?:the\s+)?$/i, '') + (end?.type === 'text' ? end.value : '')) as T];
			return sentence;
		})
	].map(tokens => tokens.map((t, i) => {
		if (t.type !== 'text') return t;
		let value = t.value;
		if (i === 0) value = value.trimStart().replace(/^(optional:\s*)?\p{Lu}(?=\p{Ll})/iu, c => c.toLowerCase());
		if (i === tokens.length - 1) value = value.replace(/[\s.;,]+$/, '');
		return text(value) as T;
	}));
	return actions.length >= 2 ? { item: food.ref, actions } : null;
}
