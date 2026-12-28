import type { StepRef } from './recipes.js';

// Turns "Add the {butter} and stir." into words and ingredients, without saying any amount twice.

export type Status = 'ok' | 'missing-sub' | 'missing-gap';
export type Token = { type: 'text'; value: string } | { type: 'ref'; ref: StepRef; status: Status; removed: boolean };

export interface Reading {
	label: (ref: StepRef) => string; // the ingredient as it will be shown
	status: (ref: StepRef) => Status;
}

export const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-Z{])/);

export const shortTimes = (text: string) => text
	.replace(/(\d)\s*[-–]\s*(\d+)[ -](min(?:ute)?s?|hours?)\b/g, '$1–$2 $3')
	.replace(/(\d+)[ -](?:minutes?|mins?)\b/g, '$1\u00a0min')
	.replace(/(\d+[½¼¾]?)[ -](?:hours?|hrs?)\b(?: (?=\d+\u00a0min))?/g, (m, n) => `${n}\u00a0hr${m.endsWith(' ') ? '\u00a0' : ''}`);

export function tokenize(text: string, refs: StepRef[] | undefined, removed: Set<string>, reading: Reading): Token[] {
	text = shortTimes(text);
	if (!refs?.length) return [{ type: 'text', value: text }];
	const tokens: Token[] = [];
	const pattern = /\{([^}]+)\}/g;
	let lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text)) !== null) {
		if (match.index > lastIndex) tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
		const id = match[1];
		const ref = refs.find(r => r.ingredientId === id);
		tokens.push(ref ? { type: 'ref', ref, status: reading.status(ref), removed: removed.has(id) } : { type: 'text', value: match[0] });
		lastIndex = pattern.lastIndex;
	}
	if (lastIndex < text.length) tokens.push({ type: 'text', value: text.slice(lastIndex) });
	return tidyAroundPills(tokens, reading.label);
}

const LEADING_AMOUNT = /(?:(?<=\S\s+)\b(?:half|all)\s+(?:of\s+)?(?:the\s+)?|\b\d+(?:[.,]\d+)?\s*(?:ml|g|kg|l|tbsp|tsp|cups?)\s+(?:of\s+)?(?:the\s+)?)$/i;

// "the 2 crushed [2 crushed garlic cloves]" or "4 of the [4 onion quarters]": say it once
function dropRepeat(text: string, label: string[]): string {
	// "Add a splash of [a splash water]"
	const ending = text.replace(/\s+of(?:\s+the)?\s*$/i, '');
	if (ending !== text && label.length > 1 && ending.toLowerCase().endsWith(label.slice(0, 2).join(' ').toLowerCase())) return ending.slice(0, -label.slice(0, 2).join(' ').length);
	const words = text.trimEnd().split(/\s+/);
	for (let n = Math.min(3, label.length - 1, words.length - 1); n > 0; n--) {
		if (words.slice(-n).join(' ').toLowerCase() === label.slice(0, n).join(' ').toLowerCase()) return `${words.slice(0, -n).join(' ')} `;
	}
	const count = text.match(/\s(\d+)\s+(?:of\s+the\s+)?$/);
	return count && count[1] === label[0] ? text.slice(0, count.index! + 1) : text;
}

function tidyAroundPills(tokens: Token[], labelOf: Reading['label']): Token[] {
	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		if (t.type !== 'ref') continue;
		const prev = tokens[i - 1];
		const label = (t.ref.mix && !t.ref.of ? t.ref.name : labelOf(t.ref).replace(/\s*\([^)]*\)$/, '')).trim().split(/\s+/);
		if (prev?.type === 'text') prev.value = dropRepeat(prev.value.replace(LEADING_AMOUNT, ''), label);
		const next = tokens[i + 1];
		if (next?.type === 'text') {
			const last = label.pop()!.replace(/[.,;:]+$/, '').replace(/s$/i, '');
			const escaped = last.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			next.value = next.value.replace(new RegExp(`^\\s*${escaped}s?(?![\\p{L}])`, 'iu'), '');
			if (next.value && !/^[\s,.;:!?)]/.test(next.value)) next.value = ' ' + next.value;
		}
	}
	return tokens;
}
