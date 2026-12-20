import { redirect } from '@sveltejs/kit';
import { RECIPES, type Recipe } from '../../../lib/recipes.js';

export const load = async ({ parent, params }) => {
	const { imported } = await parent();
	const recipe = [...RECIPES, ...((imported as Recipe[]) ?? [])].find(r => r.id === params.id);
	if (recipe && !recipe.levels) {
		redirect(307, recipe.ingredients
			? `/recipe/${recipe.id}/ingredients?level=standard`
			: `/recipe/${recipe.id}/cook?level=standard`);
	}
};
