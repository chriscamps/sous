// Finds the recipe inside a web page. Most recipe sites publish it as JSON-LD, but they
// vary a lot in how they nest and label it.

type Obj = Record<string, unknown>;

const ENTITIES: Record<string, string> = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', ndash: '–', mdash: '—',
	frac12: '½', frac14: '¼', frac34: '¾', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…',
	eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ntilde: 'ñ',
	ouml: 'ö', uuml: 'ü', auml: 'ä', iuml: 'ï', icirc: 'î', ocirc: 'ô', times: '×'
};

function decodeOnce(s: string): string {
	return s.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (whole, code: string) => {
		if (code[0] !== '#') return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? whole;
		const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
		return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
	});
}

export function plainText(value: unknown): string {
	if (typeof value !== 'string') return value == null ? '' : String(value);
	return decodeOnce(decodeOnce(value)) // some sites escape twice
		.replace(/<\s*(?:br|\/p|\/li|\/div)\s*\/?>/gi, '\n')
		.replace(/<\/?[a-z][^>]*>/gi, '')
		.replace(/[^\S\n]+/g, ' ')
		.replace(/\s*\n\s*/g, '\n')
		.trim();
}

const asList = (v: unknown): unknown[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const isType = (o: Obj, type: string) =>
	asList(o['@type']).some(t => typeof t === 'string' && t.replace(/^https?:\/\/schema\.org\//i, '').toLowerCase() === type.toLowerCase());

function parseLoose(json: string): unknown {
	const cleaned = json.trim().replace(/^<!--|-->$/g, '').replace(/^\/\/<!\[CDATA\[|\/\/\]\]>$/g, '').trim().replace(/;$/, '');
	try { return JSON.parse(cleaned); } catch { /* try again below */ }
	// Raw line breaks inside strings are common, and not valid JSON
	try { return JSON.parse(cleaned.replace(/[\u0000-\u001f]+/g, ' ')); } catch { return null; }
}

function findRecipe(value: unknown, depth = 0): Obj | null {
	if (!value || typeof value !== 'object' || depth > 6) return null;
	if (Array.isArray(value)) {
		for (const item of value) { const r = findRecipe(item, depth + 1); if (r) return r; }
		return null;
	}
	const o = value as Obj;
	if (isType(o, 'Recipe') && (o.recipeIngredient || o.ingredients || o.recipeInstructions)) return o;
	for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'hasPart']) {
		const r = findRecipe(o[key], depth + 1);
		if (r) return r;
	}
	return null;
}

function instructionLines(value: unknown): string[] {
	const lines: string[] = [];
	let n = 0;
	const step = (text: string) => { for (const t of text.split('\n')) if (t.trim()) lines.push(`${++n}. ${t.trim()}`); };
	const walk = (v: unknown) => {
		if (typeof v === 'string') { step(plainText(v)); return; }
		if (Array.isArray(v)) { v.forEach(walk); return; }
		if (!v || typeof v !== 'object') return;
		const o = v as Obj;
		if (o.itemListElement) {
			const name = plainText(o.name);
			if (name && !isType(o, 'HowToStep')) lines.push(`${name}:`);
			walk(o.itemListElement);
			return;
		}
		step(plainText(o.text ?? o.description ?? o.name));
	};
	walk(value);
	return lines;
}

/** Recipe text ready for conversion, or null if the page has no usable recipe data. */
export function extractRecipeText(html: string): string | null {
	const blocks = [...html.matchAll(/<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)]
		.map(m => parseLoose(m[1]));
	const recipe = findRecipe(blocks);
	if (!recipe) return null;

	const ingredients = asList(recipe.recipeIngredient ?? recipe.ingredients).map(plainText).filter(Boolean);
	const instructions = instructionLines(recipe.recipeInstructions);
	if (!ingredients.length || !instructions.length) return null;

	const serves = plainText(asList(recipe.recipeYield).sort((a, b) => String(b).length - String(a).length)[0]);
	const times = [['Prep', recipe.prepTime], ['Cook', recipe.cookTime], ['Total', recipe.totalTime]]
		.filter(([, v]) => v).map(([k, v]) => `${k}: ${plainText(v)}`).join('  ');
	return [
		`Name: ${plainText(recipe.name)}`,
		`Description: ${plainText(recipe.description)}`,
		serves && `Servings: ${serves}`,
		times,
		`\nIngredients:\n${ingredients.map(i => `- ${i}`).join('\n')}`,
		`\nInstructions:\n${instructions.join('\n')}`
	].filter(Boolean).join('\n');
}
