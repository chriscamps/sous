import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { convertRecipe } from '../../../lib/server/convert.js';
import { upsertImported } from '../../../lib/server/store.js';

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	const { url, text: pastedText } = body as { url?: string; text?: string };

	if (!url && !pastedText) throw error(400, 'url or text required');

	let recipeText: string;

	if (pastedText) {
		// Use pasted text directly
		recipeText = pastedText.trim();
	} else {
		// Fetch the URL
		let html: string;
		try {
			const res = await fetch(url!, {
				headers: {
					'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
					'Accept': 'text/html,application/xhtml+xml',
					'Accept-Language': 'en-GB,en;q=0.9'
				}
			});
			if (!res.ok) throw error(422, `Could not fetch page: HTTP ${res.status}`);
			html = await res.text();
		} catch (e: unknown) {
			if (e && typeof e === 'object' && 'status' in e) throw e;
			throw error(422, `Could not fetch page: ${e}`);
		}

		// Extract Recipe JSON-LD
		const jsonLdBlocks = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
			.map(m => { try { return JSON.parse(m[1]); } catch { return null; } })
			.filter(Boolean);

		function findRecipe(obj: unknown): Record<string, unknown> | null {
			if (!obj) return null;
			if (Array.isArray(obj)) {
				for (const item of obj) { const r = findRecipe(item); if (r) return r; }
				return null;
			}
			if (typeof obj === 'object' && obj !== null) {
				const o = obj as Record<string, unknown>;
				if (o['@type'] === 'Recipe') return o;
				if (o['@graph']) return findRecipe(o['@graph']);
			}
			return null;
		}

		const recipe = findRecipe(jsonLdBlocks);
		if (!recipe) throw error(422, 'No recipe data found on this page. Try pasting the recipe text instead.');

		const servings = Array.isArray(recipe.recipeYield) ? recipe.recipeYield[0] : recipe.recipeYield;
		const instructions = (recipe.recipeInstructions as unknown[] ?? [])
			.map((s, i) => `${i + 1}. ${typeof s === 'string' ? s : (s as Record<string, string>).text}`)
			.join('\n');

		recipeText = [
			`Name: ${recipe.name}`,
			`Description: ${recipe.description ?? ''}`,
			`Servings: ${servings}`,
			`Prep: ${recipe.prepTime ?? ''}  Cook: ${recipe.cookTime ?? ''}`,
			`\nIngredients:\n${(recipe.recipeIngredient as string[] ?? []).map(i => `- ${i}`).join('\n')}`,
			`\nInstructions:\n${instructions}`,
		].join('\n');
	}

	const parsed = await convertRecipe(recipeText);
	parsed.source = { ...(url ? { url } : {}), text: recipeText };

	// Persist to server-side file store
	upsertImported(parsed as unknown as import('../../../lib/recipes.js').Recipe);

	return json({ recipe: parsed });
};
