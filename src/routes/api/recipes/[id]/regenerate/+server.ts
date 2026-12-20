import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { convertRecipe, describeRecipe } from '../../../../../lib/server/convert.js';
import { readImported, upsertImported } from '../../../../../lib/server/store.js';
import type { Recipe } from '../../../../../lib/recipes.js';

export const POST: RequestHandler = async ({ params }) => {
	const old = readImported().find(r => r.id === params.id);
	if (!old) throw error(404, 'Recipe not found');

	const text = old.source?.text ?? describeRecipe(old);
	const parsed = await convertRecipe(text);
	parsed.id = old.id;
	parsed.source = old.source ?? { text };

	upsertImported(parsed as unknown as Recipe);
	return json({ ok: true });
};
