import { amountAndName, scaleQty, PART, WHOLE_PART, DESCRIBING } from './scale.ts';
import type { StepRef } from './recipes.js';

// A sentence that names many ingredients in a row is shown as a list, with the amounts in a
// column. This decides where the list is and what each row says.

export const LIST_FROM = 4;

type Tok = { type: 'text'; value: string } | { type: 'ref'; ref: StepRef; removed?: boolean };
export interface ListLayout<T> { before: T[]; rows: T[]; after: T[] }

const JOINER = /^\s*(?:,|and|,\s*and|&)?\s*(?:the\s+)?$/i;
const PLACE = /^\s*(?:together|in|into|inside|on|onto|to|over|under|around|with|from)\b/i;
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

	const lead = before.at(-1);
	if (lead?.type === 'text') before = [...before.slice(0, -1), text(lead.value.replace(/\s+(?:the|with the)?\s*$/i, m => (/with/i.test(m) ? ' with' : ''))) as T];

	// "Put [a, b, c, d] inside the turkey." reads better as "Put inside the turkey: a, b, c, d"
	const short = before.length === 1 && before[0].type === 'text' && words(before[0].value) <= 3;
	const rest = after.map(t => (t.type === 'text' ? t.value : 'x')).join('');
	if (short && PLACE.test(afterText) && !/,|\band\b/i.test(rest)) {
		before = [...before, ...after];
		after = [];
		const last = before.at(-1)!;
		if (last.type === 'text') before[before.length - 1] = text(last.value.replace(/[.\s]+$/, '')) as T;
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

const AS_PART: Record<string, string> = { zest: 'zest only', juice: 'juice only', piece: '', pieces: '' };

/** One row: the amount, and the name without repeating the amount's words. */
export function listRow(ref: StepRef, ofName: string | undefined, m: number): { amount: string; name: string } {
	const qty = ref.qty.trim();
	const name = (ref.inline && !ref.mix ? ref.inline : ref.name).toLowerCase();
	if (ref.mix && WHOLE_PART.test(name.split(' ').pop()!)) return { amount: 'all', name };
	if (!qty || ref.inline) return { amount: '', name };
	if (/^to taste$/i.test(qty)) return { amount: 'to taste', name };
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
	const amount = scaleQty(qty, m, shown).trim();
	if (whole.toLowerCase().startsWith(`${amount.toLowerCase()} `)) return { amount, name: whole.slice(amount.length + 1) };
	const split = whole.match(/^([\d½¼¾⅓⅔][\d½¼¾⅓⅔.–-]*)\s+(.+)$/);
	return split ? { amount: split[1], name: split[2] } : { amount, name: shown };
}
