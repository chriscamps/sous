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
	const measured = rows.filter(t => t.type === 'ref' && t.ref.qty.trim() && (!t.ref.inline || /^\d/.test(t.ref.inline))).length;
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

const AS_PART: Record<string, string> = { zest: 'zest only', juice: 'juice only', piece: '', pieces: '' };

/** One row: the amount, and the name without repeating the amount's words. */
export function listRow(ref: StepRef, ofName: string | undefined, m: number): { amount: string; name: string } {
	const qty = ref.qty.trim();
	// Built-in recipes write the label out in full: "2 cloves of garlic"
	const written = !ref.mix && ref.inline?.match(/^([\d½¼¾⅓⅔]+(?:\s*[×x]\s*\d+\w*)?\s?(?:tbsp|tsp|g|kg|ml|cloves?|large|tins?)*(?:\s?tins?)?)\s+(?:of\s+)?(\p{L}.*)$/iu);
	if (written) return { amount: scaleQty(written[1], m), name: written[2].toLowerCase() };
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
	const split = whole.match(/^(about\s\S+)\s+(.+)$/) ?? whole.match(/^([\d½¼¾⅓⅔][\d½¼¾⅓⅔.–-]*)\s+(.+)$/);
	return split ? { amount: split[1], name: split[2] } : { amount, name: shown };
}

// A step is shown so it can be scanned. A bold heading holds together things that belong
// together, and is whatever stays the same:
//   an action    "Stir in:"  then the ingredients
//   a food       "4 leeks"   then what to do with it
//   a thing      "Tin"       then what to do with it
// A heading needs at least two lines under it. With only one, it would just cut an
// instruction in half, so that stays a plain sentence: "Turn off the heat."
export interface Group<T> {
	kind: 'action' | 'food' | 'thing' | 'plain';
	heading: T[]; // for an action
	food: StepRef | null; // for a food
	title: string; // for a thing
	rows: T[]; // ingredients
	lines: T[][]; // bullets, or whole sentences when plain
	sentences: T[][]; // as written, for when a heading is not worth having
}

const VERBS = 'add|allow|arrange|bake|bash|baste|beat|blend|blitz|boil|bring|brush|carve|check|chop|cook|cool|cover|crush|cut|dice|discard|divide|drain|drizzle|dry|dust|fold|fry|grate|halve|heat|keep|knead|lay|leave|lift|lower|make|mash|measure|melt|microwave|mince|mix|move|open|pat|peel|pinch|place|pour|preheat|press|pull|push|put|quarter|reduce|refrigerate|remove|rest|return|rinse|roast|roll|rub|save|scatter|scrape|scrub|season|separate|serve|set|shake|simmer|slice|soak|spoon|spread|sprinkle|squeeze|stir|strain|strip|stuff|take|tear|tie|top|toss|transfer|trim|turn|warm|wash|whisk|wipe|wrap|zest|increase|crumble|close|scoop|unwrap|tip|fill|garnish|glaze|loosen|toast|shred';
const ACTION = new RegExp(`^(optional:\\s*)?(?:\\w+ly\\s+)?(?:${VERBS})(?:-\\w+)?(?:\\s+(?:in|off|out|up|and\\s+(?:\\w+ly\\s+)?(?:${VERBS})))?\\s*(?:(?:the|a|an)\\s+)?$`, 'i');
// "the [chicken] bones": the word after belongs to the food
const PART_OF = /^\s*(?:bones?|thighs?|skin|legs?|wingtips?|cavity|juices|timer|stalks?|leaves|bulb|breasts?|meat|head|ends?|tops?|shells?|seeds|trimmings|scraps|offcuts)\b/i;
const AND_NOUN = new RegExp(`^\\s*and\\s+(?!(?:\\w+ly\\s+)?(?:then|${VERBS})\\b)`, 'i');
const STATE = /^\s*(?:is|are|has|have|look|feel|run|runs|reads?|starts?|turns?|changes?)\b/i;
const NEXT_ACTION = new RegExp(`(?:,?\\s+and\\s+then|,?\\s+then|,?\\s+and)\\s+(?=(?:\\w+ly\\s+)?(?:${VERBS})\\b)`, 'i');

// Kit and part-made dishes that a step can be about, longest first
const THINGS = 'pasta water|meatballs|roasting tin|baking tin|pie dish|baking dish|baking tray|baking sheet|baking parchment|parchment|food processor|griddle pan|frying pan|meat thermometer|thermometer|wellington|parcels?|oven|foil|sauce|gravy|dough|batter|pasta|buns?|pie|cakes?|tortillas|liquid|juices|chilli|curry|work surface|cling film|pan|tin|dish|bowl|tray';
const THING = new RegExp(`\\b(${THINGS})\\b`, 'i');
const IN_THE_PAN = /^(?:optional:\s*)?(?:bring|simmer|boil|cover|remove the lid|turn (?:up|down|off) the heat|lower the heat|cook|stir|fry|reduce)\b/i;

const foodOf = (ref: StepRef) => ref.of ?? ref.ingredientId ?? ref.name;
const isPlural = (name: string) => /[^s]s$/i.test(name.trim()) && !/(?:hummus|couscous|asparagus|molasses|swiss)$/i.test(name.trim());
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function bullet<T extends Tok>(tokens: T[]): T[] {
	return tokens.map((t, i) => {
		if (t.type !== 'text') return t;
		let value = t.value;
		if (i === 0) value = value.trimStart().replace(/^(optional:\s*)?\p{Lu}(?=\p{Ll})/iu, c => c.toLowerCase());
		if (i === tokens.length - 1) value = value.replace(/[\s.;,]+$/, '');
		return text(value) as T;
	});
}

/** A sentence under its food's own heading: "Pull the meat off the chicken bones" needs no "chicken". */
function withoutFood<T extends Tok>(tokens: T[], food: StepRef, name: string): T[][] {
	const at = tokens.findIndex(t => t.type === 'ref' && foodOf(t.ref) === foodOf(food));
	const ref = tokens[at];
	const before = tokens[at - 1];
	const after = tokens[at + 1];
	if (ref?.type !== 'ref' || before?.type !== 'text') return [tokens];
	// "Cut 1 onion", "the other onion": the amount matters, so it stays
	if (/--part/.test(ref.ref.ingredientId ?? '')) return [tokens];
	const tail = after?.type === 'text' ? after.value : '';
	const rest = tokens.slice(at + 2);
	const head = tokens.slice(0, at - 1);

	if (!head.length && ACTION.test(before.value) && !PART_OF.test(tail) && !STATE.test(tail) && !AND_NOUN.test(tail)) {
		const verb = before.value.replace(/\s*(?:(?:the|a|an)\s+)?$/i, '');
		const joined = `${verb}${/^[\s.,;:]/.test(tail) || !tail ? '' : ' '}${tail}`;
		if (rest.length) return [[text(joined) as T, ...rest]];
		return joined.split(NEXT_ACTION).map(part => [text(part) as T]);
	}
	let word: string;
	if (STATE.test(tail)) word = before.value.replace(/\b(?:the|a|an)\s+$/i, '') + (isPlural(name) ? 'they' : 'it');
	else if (PART_OF.test(tail)) word = before.value.trimEnd(); // "the [chicken] bones" is just "the bones"
	else if (!new RegExp(`\\b(?:the|a|an|of|with|to|over|on|in|from|under|around|into|off|${VERBS})\\s+$`, 'i').test(before.value)) return [tokens]; // "spare [pastry]"
	else word = before.value.replace(/\b(?:the|a|an)\s+$/i, '') + (isPlural(name) ? 'them' : 'it');
	return [[...head, text(`${word}${/^[\s.,;:]/.test(tail) || !tail ? '' : ' '}${tail}`) as T, ...rest]];
}

/** The same for one sentence on its own. Null when the food cannot leave it: "Mix the [flour] into the sauce" can, "Spare [pastry]" cannot. */
export function foodLines<T extends Tok>(tokens: T[], food: StepRef, name: string): T[][] | null {
	const lines = withoutFood(tokens, food, name);
	return lines.length === 1 && lines[0] === tokens || lines.some(l => !l.some(t => t.type === 'ref' || /\p{L}/u.test(t.value))) ? null : lines.map(bullet);
}

function thingHeading<T extends Tok>(tokens: T[]): { title: string; line: T[] } | null {
	const only = tokens.length === 1 && tokens[0].type === 'text' ? tokens[0].value : null;
	const all = tokens.map(t => (t.type === 'text' ? t.value : ' ')).join('');
	// "Check the onion is soft", "Wait until the lamb timer shows 20 min"
	const about = only?.match(/^(\s*(?:check|wait until|make sure)(?:\s+that)?)\s+the\s+(\p{L}+)\s+(timer|is|are)\b(.*)$/isu);
	if (about) {
		const word = about[3].toLowerCase() === 'timer' ? 'the timer' : `${isPlural(about[2]) ? 'they' : 'it'} ${about[3]}`;
		return { title: capital(about[2].toLowerCase()), line: [text(`${about[1]} ${word}${about[4]}`) as T] };
	}
	if (only && /^\s*(?:optional:\s*)?(?:roast|bake)\b/i.test(only)) return { title: 'Oven', line: tokens };
	const found = all.match(THING);
	if (IN_THE_PAN.test(all) && (!found || /^(?:pan|liquid|sauce)$/i.test(found[1]) || !new RegExp(`^\\s*\\w+\\s+(?:the\\s+)?${found[1]}`, 'i').test(all))) {
		return { title: 'Pan', line: only ? [text(only.replace(/^(\s*\w+)\s+the\s+pan\b/i, '$1')) as T] : tokens };
	}
	if (!found) return null;
	const title = capital(found[1].toLowerCase());
	if (!only) return { title, line: tokens };
	return { title, line: [text(withoutThing(only, title)) as T] };
}

/** "Heat the oven to 220°C" under "Oven" is "heat to 220°C". */
function withoutThing(sentence: string, title: string): string {
	const direct = sentence.match(new RegExp(`^((?:optional:\\s*)?(?:${VERBS})(?:\\s+(?:out|off|up))?)\\s+(?:the|an?)\\s+${title}\\b(.*)$`, 'is'));
	return direct && !AND_NOUN.test(direct[2]) && !STATE.test(direct[2]) && !/^\s*of\b/i.test(direct[2])
		? `${direct[1]}${direct[2]}`
		: sentence.replace(new RegExp(`\\s+of\\s+${title}(?=[\\s.]|$)`, 'i'), '');
}

const PLAIN = ''; // nothing in the sentence makes a good heading

// "Heat [oil, butter] in a casserole, then add [onions]" is two instructions. Kept as one, the
// casserole would be cut off from "Heat".
function splitAfterList<T extends Tok>(tokens: T[]): T[][] {
	const list = listLayout(tokens);
	if (!list) return [tokens];
	const at = tokens.lastIndexOf(list.rows.at(-1)!) + 1;
	const next = tokens[at];
	if (next?.type !== 'text' || !PLACE.test(next.value) || /^\s*together\b/i.test(next.value)) return [tokens];
	const cut = next.value.match(NEXT_ACTION);
	if (!cut) return [tokens];
	const rest = next.value.slice(cut.index! + cut[0].length);
	return [
		[...tokens.slice(0, at), text(`${next.value.slice(0, cut.index)}.`) as T],
		...splitAfterList([text(capital(rest)) as T, ...tokens.slice(at + 1)])
	];
}

const BARE_ADD = /^\s*(?:add|stir in|tip in)(?:,?\s*(?:and\s+)?stir)?[\s.]*$/i;

/** Puts a whole step into headings and bullets. */
export function stepGroups<T extends Tok>(sentences: T[][], nameOf: (ref: StepRef) => string): Group<T>[] {
	const out: Group<T>[] = [];
	const plain = (tokens: T[]) => tokens.map(t => (t.type === 'text' ? t.value : `{${t.ref.name}}`)).join('').toLowerCase();
	const start = (g: Partial<Group<T>> & Pick<Group<T>, 'kind'>) => out.push({ heading: [], food: null, title: '', rows: [], lines: [], sentences: [], ...g });

	const addLine = (tokens: T[]) => {
		const last = out.at(-1);
		// What follows a list of ingredients simply comes next
		if (last?.kind === 'action' || last?.kind === 'plain') { start({ kind: 'plain', sentences: [tokens] }); return; }
		if (last) {
			last.sentences.push(tokens);
			const only = last.kind === 'thing' && tokens.length === 1 && tokens[0].type === 'text' ? tokens[0].value : null;
			last.lines.push(bullet(only ? [text(withoutThing(only, last.title)) as T] : tokens));
			return;
		}
		const thing = thingHeading(tokens);
		start({ kind: 'thing', title: thing?.title ?? PLAIN, lines: [bullet(thing?.line ?? tokens)], sentences: [tokens] });
	};

	for (const tokens of sentences.flatMap(raw => splitAfterList(raw.filter(t => !(t.type === 'text' && !t.value) && !(t.type === 'ref' && t.removed))))) {
		if (!tokens.length) continue;
		const list = listLayout(tokens);
		const last = out.at(-1);
		if (list) {
			if (last?.kind === 'action' && plain(last.heading) === plain(list.before)) last.rows.push(...list.rows);
			else start({ kind: 'action', heading: list.before, rows: list.rows });
			if (list.after.length) addLine(list.after);
			continue;
		}
		const refs = tokens.flatMap(t => (t.type === 'ref' ? [t.ref] : []));
		if (!refs.length) { addLine(tokens); continue; }
		const same = last?.kind === 'food' && refs.some(r => foodOf(r) === foodOf(last.food!));
		const food = same ? last!.food! : refs[0];
		const lead = tokens[0].type === 'text' ? tokens[0].value : '';
		const leads = foodOf(refs[0]) === foodOf(food) && tokens[1]?.type === 'ref' && ACTION.test(lead);
		// "Serve with the potatoes" carries on from what came before
		if (!same && !leads && last && !food.qty.trim()) { addLine(tokens); continue; }
		// "Pour the sauce over the chicken" is about the sauce
		const kit = !same && !leads ? lead.match(new RegExp(`^((?:${VERBS})(?:\\s+(?:out|off|up))?)\\s+the\\s+(${THINGS})\\b(.*)$`, 'is')) : null;
		if (kit && !AND_NOUN.test(kit[3])) {
			start({ kind: 'thing', title: capital(kit[2].toLowerCase()), lines: [bullet([text(`${kit[1]}${kit[3]}`) as T, ...tokens.slice(1)])], sentences: [tokens] });
			continue;
		}
		if (!same) start({ kind: 'food', food });
		out.at(-1)!.sentences.push(tokens);
		out.at(-1)!.lines.push(...withoutFood(tokens, food, nameOf(food)).map(bullet));
	}
	// Once ingredients have gone in, the rest is about the whole mixture, not the last thing added
	const listAt = out.findIndex(g => g.kind === 'action');
	return out.map((g, i) => {
		// "2 cloves garlic" over a lone "add" is slower to read than "Add the 2 cloves garlic"
		const bareAdd = g.kind === 'food' && g.lines.some(l => l.length === 1 && l[0].type === 'text' && BARE_ADD.test(l[0].value));
		const enough = g.kind === 'action' || !bareAdd && (g.kind !== 'plain' && g.lines.length > 1 && (g.kind === 'food' || g.title !== PLAIN) && !(listAt >= 0 && i > listAt));
		return enough ? g : { ...g, kind: 'plain' as const, food: null, title: '', lines: g.sentences };
	});
}
