export interface Scaled {
	text: string;
	hint?: string;
}

const FRAC: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const NUM = /^(\d+(?:\.\d+)?\s?[¼½¾⅓⅔]|\d+\s+\d\/\d|\d+\/\d+|[¼½¾⅓⅔]|\d+(?:\.\d+)?)/;
const PACK = /\b(can|tin|jar|pack|packet|carton|bottle|tub|bag|block)s?\b/i;
const HALVES = /onion|carrot|parsnip|leek|swede|cabbage|cauliflower|pepper(?!corn)|lemon|lime|avocado|aubergine|courgette|bunch|block|head\b/i;
const QUALITATIVE = /^(to\b|pinch|a\s|handful|small\b|large\s+bunch|bunch)/i;
const UNIT = /^(kg|g|ml|l|tbsp|tsp|tablespoons?|teaspoons?|cups?|oz|lb)\b/i;

function parseNum(s: string): number {
	let t = s.trim();
	let total = 0;
	const frac = t.match(/[¼½¾⅓⅔]$/);
	if (frac) {
		total += FRAC[frac[0]];
		t = t.slice(0, -1).trim();
	}
	const mixed = t.match(/^(\d+)\s+(\d)\/(\d)$/);
	if (mixed) return total + +mixed[1] + +mixed[2] / +mixed[3];
	const simple = t.match(/^(\d+)\/(\d+)$/);
	if (simple) return total + +simple[1] / +simple[2];
	return total + (t ? parseFloat(t) : 0);
}

function fmt(n: number, step = 0.25): string {
	const r = Math.round(n / step) * step;
	const whole = Math.floor(r + 1e-9);
	const f = Math.round((r - whole) * 4) / 4;
	const sym = f === 0.25 ? '¼' : f === 0.5 ? '½' : f === 0.75 ? '¾' : '';
	if (!whole && !sym) return '0';
	return `${whole || ''}${sym}`;
}

function roundMetric(n: number): number {
	if (n < 10) return Math.max(1, Math.round(n));
	if (n <= 250) return Math.round(n / 5) * 5;
	if (n <= 1000) return Math.round(n / 10) * 10;
	return Math.round(n / 50) * 50;
}

function roundWhole(n: number, halves: boolean): number {
	if (halves) return Math.max(0.5, Math.round(n * 2) / 2);
	return Math.max(1, Math.round(n));
}

function roundPacks(n: number): { value: number; hint?: string } {
	const value = Math.max(1, Math.floor(n + 0.5));
	const diff = value - n;
	if (diff >= 0.35) return { value, hint: 'a little extra is fine' };
	if (diff <= -0.35) return { value, hint: 'a little less is fine' };
	return { value };
}

function pluralisePack(rest: string, count: number): string {
	return rest.replace(PACK, (_m, w: string) => (count === 1 ? w : `${w}s`));
}

const COUNTABLE = /^(egg|onion|leek|parsnip|shallot|pepper|clove|slice|carrot|tomato|potato|lemon|lime|thigh|breast|fillet|sausage|stick|sprig|chilli|courgette|apple|banana|leaf|rasher|steak|chop|bulb|bunch|aubergine|block|piece)(e?s)?$/i;

export const PART = /^(quarters?|halves|half|wedges?|slices?|juice|zest|leaves|stalks?|matchsticks|cloves?|rings?|chunks?|batons?|pieces?|cubes?|strips?|florets?|pur[eé]e|skins?)\b/i;

function pluraliseItem(rest: string, n: number): string {
	const words = rest.split(' ');
	// "2 sticks celery": the first word is what is being counted, so leave the rest alone
	for (let i = 0; i < Math.min(words.length, 3); i++) {
		const m = words[i].match(/^([A-Za-z]+)([,;.]?)$/);
		if (!m || !COUNTABLE.test(m[1])) continue;
		if (!m[2] && PART.test(words[i + 1] ?? '')) continue; // "lemon quarters", not "lemons quarters"
		const base = m[1].replace(/(es|s)$/i, (x) => (/^(tomato|potato|onion|chilli)/i.test(m[1]) && x === 'es' ? '' : x === 'es' ? 'e' : ''));
		const root = /^(tomato|potato|bunch)e?s?$/i.test(m[1]) ? m[1].replace(/e?s$/i, '') : base || m[1];
		words[i] = (n > 1 && /chilli$/i.test(root) ? `${root}es` : n > 1 ? root + (/(o|ch|sh)$/i.test(root) ? 'es' : 's') : root) + m[2];
		break;
	}
	return words.join(' ');
}

const BIRD = /(?:^|\s)(chicken|turkey|duck|goose)$/i;
const SMALLEST_KG: Record<string, number> = { chicken: 1.2, turkey: 3, duck: 1.5, goose: 3.5 };

// No shop sells a 500g whole chicken, so a small share of one is bought as pieces
function birdPieces(qty: string, m: number, name: string): string | null {
	const bird = name.trim().match(BIRD)?.[1].toLowerCase();
	const weight = qty.match(/(\d+(?:\.\d+)?)\s?(kg|g)\b/i);
	if (!bird || !weight || m >= 1 || /each/i.test(qty)) return null;
	const whole = /^1\s*(?:(?:extra[- ])?(?:large|medium|small|whole)\s*)?\(/i.test(qty) || (/whole/i.test(name) && /^\d/.test(qty));
	const kg = (parseFloat(weight[1]) / (/^g$/i.test(weight[2]) ? 1000 : 1)) * m;
	return whole && kg < SMALLEST_KG[bird] ? `about ${scaleQtyDetail(weight[0], m).text}` : null;
}

export function scaleQtyDetail(qty: string, m: number, name = ''): Scaled {
	if (m === 1) return { text: qty };
	let q = qty.trim();
	// "300ml + 1 can": scale each amount
	if (/\s\+\s/.test(q)) return { text: q.split(/\s\+\s/).map(part => scaleQtyDetail(part, m, name).text).join(' + ') };
	const pieces = birdPieces(q, m, name);
	if (pieces) return { text: `${pieces} bone-in pieces` };
	if (/^(a\s+)?thumb/i.test(q) && m >= 1.5) return { text: `${Math.round(m)} × ${q.replace(/^a\s+/i, '')}` };
	if (QUALITATIVE.test(q)) return { text: qty };
	q = q.replace(/^half\b\s*(?:an?\s+)?/i, '½ ').replace(/^one\s+/i, '1 ');

	const first = q.match(NUM);
	if (!first) return { text: qty };
	let after = q.slice(first[0].length);
	let lo = parseNum(first[0]) * m;
	let hi: number | null = null;

	const times = after.match(/^\s*[×x]\s*(.+)$/i);
	const range = after.match(/^\s*[-–]\s*(\d+(?:\.\d+)?)(.*)$/);
	if (times) {
		const rest = times[1];
		if (PACK.test(rest)) {
			const { value, hint } = roundPacks(lo);
			return { text: `${value} × ${pluralisePack(rest, value)}`, hint };
		}
		return { text: `${roundWhole(lo, false)} × ${rest}` };
	}
	if (range) {
		hi = parseFloat(range[1]) * m;
		after = range[2];
	}

	const modifier = after.trimStart().match(/^(heaped|level|rounded)\s+/i);
	const unit = after.trimStart().slice(modifier ? modifier[0].length : 0).match(UNIT);
	const gap = after.startsWith(' ') ? ' ' : '';
	const rest = after.trimStart().slice(modifier ? modifier[0].length : 0);
	const modText = modifier ? modifier[0] : '';

	if (unit) {
		let u = unit[1];
		let mod = modText;
		// "800g (2 x 400g tins)": the tins have to shrink with the weight
		const tail = rest.slice(unit[0].length).replace(/^(\s*\((?:about\s+)?)(\d[^)]*)\)/i, (all, open: string, inner: string) =>
			/\beach\b/i.test(inner) ? all : `${open}${scaleQtyDetail(inner, m, name).text})`);
		let a = lo;
		let b = hi;
		// Nobody can measure ¾ of a rounded spoon, so count it in level ones: about half as much again
		const level = !!modifier && !/level/i.test(mod) && b === null && Math.abs(a - Math.round(a)) > 0.01;
		if (level) {
			a *= /heaped/i.test(mod) ? 2 : 1.5;
			mod = '';
		}
		if (/^(tbsp|tablespoons?)$/i.test(u) && a < 0.9 && Math.abs(a - 0.5) > 0.01) {
			a *= 3;
			if (b !== null) b *= 3;
			u = 'tsp';
		} else if (!mod && /^(tsp|teaspoons?)$/i.test(u) && a >= 3) {
			a /= 3;
			if (b !== null) b /= 3;
			u = 'tbsp';
		}
		if (/^(g|ml)$/i.test(u) && hi === null && PACK.test(tail) && !/^\s*\(/.test(tail)) {
			const packs = roundPacks(lo / parseNum(first[0]));
			const size = `${first[0]}${gap}${u}`;
			return { text: packs.value === 1 ? `${size}${pluralisePack(tail, 1)}` : `${packs.value} × ${size}${pluralisePack(tail, packs.value)}`, hint: packs.hint };
		}
		if (/^(tsp|teaspoons?)$/i.test(u) && b === null && a < 0.19) return { text: `a pinch${tail}` };
		if (/^(kg|l)$/i.test(u) && b === null && a < 1) {
			a *= 1000;
			u = /^l$/i.test(u) ? 'ml' : 'g';
		}
		const metric = /^(g|ml)$/i.test(u);
		if (metric && a >= 1000 && b === null) {
			const kg = Math.round((a / 1000) * 4) / 4;
			return { text: `${fmt(kg)}${u === 'ml' ? ' litres' : `${gap}kg`}${tail}` };
		}
		const f = (n: number) => (metric ? String(roundMetric(n)) : fmt(n, n >= (level ? 1 : 1.75) ? 0.5 : 0.25));
		const nums = b === null ? f(a) : `${f(a)}–${f(b)}`;
		return { text: `${nums}${gap}${mod}${u}${tail}` };
	}

	// "2 (about 300g)": scale the weight in the brackets too, and drop any other numbers
	const sized = after.match(/^\s+((?:extra[- ])?(?:large|medium|small|whole|good-sized))(?=\s*\()/i);
	const bracket = after.slice(sized ? sized[0].length : 0).match(/^\s?\(([^)]*)\)(.*)$/);
	if (bracket && !PACK.test(after)) {
		const each = /\beach\b/i.test(bracket[1]);
		const inner = each ? ` (${bracket[1]})` : /\d\s?(g|kg|ml|l)\b/i.test(bracket[1])
			? ` (${bracket[1].replace(/\d+(?:\.\d+)?\s?(?:kg|g|ml|l)\b/gi, w => scaleQtyDetail(w, m).text)})`
			: /\d/.test(bracket[1]) ? '' : ` (${bracket[1]})`;
		const n = roundWhole(lo, HALVES.test(name));
		// A "large" chicken shrunk from 2kg to 1.5kg is no longer large
		const size = sized && (each || Math.abs(n / lo - 1) < 0.15) ? ` ${sized[1]}` : '';
		return { text: `${fmt(n, 0.5)}${size}${inner}${bracket[2] ? pluraliseItem(bracket[2], n) : ''}` };
	}

	if (PACK.test(rest) && hi === null) {
		const { value, hint } = roundPacks(lo);
		return { text: `${value} ${pluralisePack(rest, value)}`, hint };
	}

	const halves = HALVES.test(rest) || HALVES.test(name);
	const nums =
		hi === null ? fmt(roundWhole(lo, halves), 0.5) : `${fmt(roundWhole(lo, halves), 0.5)}–${fmt(roundWhole(hi, halves), 0.5)}`;
	const count = hi ?? roundWhole(lo, halves);
	return { text: `${nums}${gap}${pluraliseItem(rest, hi === null ? roundWhole(lo, halves) : count)}` };
}

export function scaleQty(qty: string, m: number, name = ''): string {
	return scaleQtyDetail(qty, m, name).text;
}

/** The amount and name together, as shown in a step: "2 onions", "200g butter", "salt". */
export function amountAndName(qty: string, name: string, m: number): string {
	const q = qty.trim();
	// "to taste salt" and "to serve rice" read badly in a sentence
	if (/^(to|as|for)\b/i.test(q)) return name;
	const pieces = birdPieces(q, m, name);
	if (pieces) return `${pieces} bone-in ${name.replace(/^whole\s+/i, '')} pieces`;
	const text = scaleQty(`${q} ${name}`.trim(), m, name).replace(/^a pinch (?!of\b)/, 'a pinch of ');
	// "1 large (about 2kg) chicken" reads better as "1 large chicken (about 2kg)"
	const weighed = PACK.test(q) ? null : text.match(/^([\d½]+(?:\s[a-z-]+)?)\s(\([^)]*\))\s(.+)$/i);
	if (weighed) return `${weighed[1]} ${pluraliseItem(weighed[3], parseNum(weighed[1].split(' ')[0]))} ${weighed[2]}`;
	const count = text.match(/^(\d+)\s+(.*)$/);
	return m === 1 && count && !UNIT.test(count[2]) && !/^[×x]\s/.test(count[2]) ? `${count[1]} ${pluraliseItem(count[2], +count[1])}` : text;
}

// Leaves, stalks and so on: all of what was prepared goes in, and a weight would describe the
// whole bunch rather than this part of it
export const WHOLE_PART = /^(leaves|stalks?|sprigs?|tops?|meat)\b/i;
export const DESCRIBING = /^(?:(?:unwaxed|large|small|medium|fresh|ripe|free-range)\s+)+/i;

/** Something prepared earlier, with how much to add: "2 chopped onions", "lemon quarters (2 lemons)". */
export function preparedAmount(qty: string, name: string, ofName: string | undefined, m: number): string {
	const q = qty.trim();
	const last = name.split(' ').pop()!;
	if (!q || WHOLE_PART.test(last)) return name;
	// A bare number counts whole lemons, so "2 lemon quarters" would be wrong
	if (PART.test(last) && !new RegExp(`\\b${last}\\b`, 'i').test(q) && !/\d\s?(?:g|kg|ml|l)$/i.test(q)) {
		return `${name} (${/^[\d½¼¾⅓⅔.\s–-]+$/.test(q) && ofName ? amountAndName(q, ofName.replace(DESCRIBING, ''), m) : scaleQty(q, m, name)})`;
	}
	return amountAndName(q, name, m);
}
