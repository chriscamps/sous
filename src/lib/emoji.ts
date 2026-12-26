import type { Recipe } from './recipes.js';

// First match wins, so more specific dishes come first
const EMOJI: [RegExp, string][] = [
	[/\b(spaghetti|pasta|lasagne|lasagna|carbonara|linguine|macaroni|mac and cheese|bolognese)\b/, '🍝'],
	[/\b(curry|tikka|masala|korma|dal|dhal|biryani)\b/, '🍛'],
	[/\b(noodles?|ramen|pho|pad thai)\b/, '🍜'],
	[/\bpizza\b/, '🍕'],
	[/\b(tacos?|fajitas?|burritos?|enchiladas?)\b/, '🌮'],
	[/\b(burgers?)\b/, '🍔'],
	[/\bpancakes?\b/, '🥞'],
	[/\b(cookies?|biscuits?|brownies?|shortbread)\b/, '🍪'],
	[/\b(pies?|tarts?|quiche)\b/, '🥧'],
	[/\b(cakes?|cupcakes?|dessert|pudding|crumble|cheesecake)\b/, '🍰'],
	[/\b(bread|loaf|focaccia|buns?|rolls?|baking)\b/, '🍞'],
	[/\b(soup|stew|casserole|chilli|chili|broth)\b/, '🍲'],
	[/\bsalad\b/, '🥗'],
	[/\b(fish|salmon|cod|tuna|haddock|mackerel|seafood)\b/, '🐟'],
	[/\b(prawns?|shrimps?)\b/, '🍤'],
	[/\b(chicken|turkey|duck|poultry)\b/, '🍗'],
	[/\b(beef|steak|lamb|pork|roast)\b/, '🥩'],
	[/\b(eggs?|omelette|frittata)\b/, '🍳'],
	[/\b(rice|risotto|paella)\b/, '🍚']
];

/** A small picture for the dish, from its title first and its tags second. */
export function recipeEmoji(recipe: Pick<Recipe, 'title' | 'tags'>): string {
	for (const text of [recipe.title, (recipe.tags ?? []).join(' ')]) {
		const hit = EMOJI.find(([pattern]) => pattern.test(text.toLowerCase()));
		if (hit) return hit[1];
	}
	return '🍴';
}
