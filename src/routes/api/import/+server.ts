import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { convertRecipe } from '../../../lib/server/convert.js';
import { extractRecipeText } from '../../../lib/server/extract.js';
import { freeId } from '../../../lib/server/normalise.js';
import { readImported, upsertImported } from '../../../lib/server/store.js';
import { RECIPES } from '../../../lib/recipes.js';

const PASTE_INSTEAD = 'Try copying the recipe from the page and using "Paste text" instead.';

// Enough for any recipe plus the clutter of a copied page, without paying to read a whole site
const MAX_TEXT = 40_000;

// Temporary, to compare quality and cost side by side on the test site
const TRIAL_MODEL = 'claude-haiku-5-5';

async function fetchPage(url: string): Promise<string> {
	let parsed: URL;
	try {
		parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
	} catch {
		throw error(400, "That doesn't look like a web address. Check it and try again.");
	}
	let res: Response;
	try {
		res = await fetch(parsed, {
			headers: {
				'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
				'Accept': 'text/html,application/xhtml+xml',
				'Accept-Language': 'en-GB,en;q=0.9'
			},
			signal: AbortSignal.timeout(20_000)
		});
	} catch {
		throw error(422, `That page couldn't be reached. Check the address, or: ${PASTE_INSTEAD}`);
	}
	if (res.status === 404) throw error(422, "That page doesn't exist. Check the address.");
	if (!res.ok) throw error(424, "This website doesn't let Sous read its pages.");
	return res.text();
}

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	const { url, text: pastedText, trial } = body as { url?: string; text?: string; trial?: boolean };

	if (!url && !pastedText) throw error(400, 'Add a web address or some recipe text first.');

	const recipeText = pastedText ? pastedText.trim() : extractRecipeText(await fetchPage(url!.trim()));
	if (!recipeText) throw error(422, `No recipe was found on that page. ${PASTE_INSTEAD}`);

	const { recipe, usage, unused } = await convertRecipe(recipeText.slice(0, MAX_TEXT), trial === true ? TRIAL_MODEL : undefined);
	if (trial === true) recipe.title += ' (cheaper model)';
	recipe.id = freeId(recipe.id, [...RECIPES, ...readImported()].map(r => r.id));
	recipe.source = { ...(url ? { url } : {}), text: recipeText };

	// Persist to server-side file store
	upsertImported(recipe);

	return json({ recipe, usage, unused });
};
