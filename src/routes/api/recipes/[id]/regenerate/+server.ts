import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { convertRecipe, describeRecipe } from '../../../../../lib/server/convert.js';
import { readImported, upsertImported } from '../../../../../lib/server/store.js';

export const POST: RequestHandler = async ({ params }) => {
	const old = readImported().find(r => r.id === params.id);
	if (!old) throw error(404, 'Recipe not found');

	const text = old.source?.text ?? describeRecipe(old);
	const { recipe, usage } = await convertRecipe(text);
	recipe.id = old.id;
	recipe.source = old.source ?? { text };

	upsertImported(recipe);
	return json({ ok: true, usage });
};
