import { readFileSync } from 'fs';
import { resolve } from 'path';
import { error } from '@sveltejs/kit';
import type { Recipe } from '../recipes.js';

function getApiKey(): string {
	// Try process.env first (production / injected env)
	if (process.env.ANTHROPIC_API_KEY?.startsWith('sk-')) return process.env.ANTHROPIC_API_KEY.trim();
	// Fall back to reading .env directly (local dev)
	try {
		const content = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
		return content.match(/ANTHROPIC_API_KEY=(.+)/)?.[1]?.trim() ?? '';
	} catch { return ''; }
}

export async function convertRecipe(recipeText: string): Promise<Record<string, unknown>> {
	const prompt = `Convert this recipe into a structured JSON object matching this TypeScript interface:

interface Ingredient {
  id: string;           // kebab-case unique id, e.g. "spaghetti"
  name: string;         // ingredient name only, no quantity
  qty: string;          // quantity and unit, e.g. "200g", "2 tbsp", "1 large"
  essential: boolean;   // false for garnishes, optional extras
  substitute?: string;  // one plain-English substitution if commonly swapped
}

interface StepRef {
  ingredientId: string; // matches an ingredient's id field
  name: string;         // ingredient display name
  qty: string;          // quantity used in this step specifically
  mix?: boolean;        // true only when this refers to an intermediate mix made in an earlier step (see rules); then qty is "" and name is the mix's short name
}

interface Step {
  id: string;           // kebab-case unique id, e.g. "boil-pasta"
  goal?: string;        // 3-6 word headline for what this step achieves
  instructions?: string[]; // 1-2 short action sentences, 20 words each at most; use {ingredientId} tokens inline where ingredients are added, e.g. "Add the {pancetta} and stir until golden."
  note?: string;        // optional tip or context
  action?: 'prep' | 'mix' | 'cook' | 'add' | 'boil' | 'rest' | 'serve';
  timer?: number;       // seconds, only if the step has a specific wait time
  section?: string;     // the objective this step belongs to (see SECTIONS rule); identical text on every step in the same section
  refs?: StepRef[];     // all ingredients used in this step — one entry per {ingredientId} token used
  essential?: boolean;  // false for finishing/garnish/optional plating steps; omit or true for all core cooking steps
}

interface Recipe {
  id: string;           // kebab-case from the title
  title: string;
  subtitle: string;     // one-sentence description, plain and factual
  serves: number;
  totalMins: number;    // prep + cook combined
  difficulty: 'easy' | 'medium' | 'involved';
  tags: string[];
  ingredients: Ingredient[];
  steps: {
    standard: Step[];
  };
}

Rules:
- Each step should represent ONE clear action. A step is read at a glance on a phone, mid-cooking: at most 2 instructions, each a single sentence of at most 20 words. If the source has a long paragraph, split it into several consecutive steps in the same section. Do not drop times, temperatures, quantities or warnings to make it shorter
- Keep instructions concise and direct — no flowery language
- goal should be short: "Boil the pasta", "Make the sauce"
- Set timer only when there is an explicit time (e.g. "cook for 10 minutes" → 600)
- action should reflect the dominant action in the step
- Ingredient id should be the base ingredient only, e.g. "parmesan" not "grated-parmesan"
- Mark ingredient essential: false only for genuine optionals (garnishes, "to taste" extras)
- Mark step essential: false only for finishing touches — plating, garnishing, optional resting. Core cooking, prep, sauce, and assembly steps are always essential: true (or omit the field)
- For refs: include every ingredient actively used in a step; the qty in refs is the amount used in THAT step specifically
- For {ingredientId} tokens: use them when naming an ingredient in an instruction sentence, e.g. "Cook the {pancetta} until crisp" — not every mention, just where an ingredient is introduced or first used in that step
- Every {ingredientId} used in instructions MUST have a matching entry in refs
- The pill shown for an {ingredientId} token already displays the quantity from refs (e.g. "half a piece of ginger", "100ml water"). So in instruction text never write amounts, fractions or words like "half the", "all the", "100ml" right before or after a token. Write "Put the {ginger}, {onion} and {garlic} in a food processor with the {water}", not "Put half the {ginger} ... with 100ml {water}". Do not repeat the ingredient name after a token (not "{ginger} ginger")
- Prepared or made items are NOT shopping-list ingredients, but they get a pill: this covers (a) mixes, purées, sauces, doughs and marinades made in an earlier step, and (b) an ingredient already prepared in an earlier prep step (sliced chilli, ginger matchsticks, chopped spring onions, orange juice, grated cheese). Never add them to the ingredients list. In a later step that uses them, use an {id} token with id "mix-<name>" and a refs entry {"ingredientId": "mix-<name>", "name": "<short lowercase name, e.g. sliced chilli>", "qty": "", "mix": true}. Never write such an item as plain text. Write the sentence naturally around the token without repeating the word, e.g. "Combine the {mix-sliced-chilli}, {mix-ginger-matchsticks} and {soy-sauce} in a bowl"
- Every instruction MUST start with an action verb (Slice, Trim, Quarter, Combine, Add, Stir...) and be a full sentence. Never write an instruction that is only an ingredient or token (not "{pak-choi}."): write "Trim and quarter the {pak-choi}."
- EVERY mention of a shopping-list ingredient in an instruction must be a {ingredientId} token, not just the first, including later mentions like "until the salmon is cooked through". For a repeat mention with no new amount, give that refs entry qty "" and inline set to the plain lowercase ingredient name (e.g. "salmon"), so the pill shows just the name
- SECTIONS: give EVERY step a "section": split the recipe into 3 to 5 sequential sections, each an objective of the dish in cooking order (e.g. "Prep", "Aromatic purée", "Brown the chicken", "Build the curry", "Serve"). 1-4 words, sentence case, no numbering. All steps of a section are consecutive and carry exactly the same text. Never return to an earlier section. Short recipes may use 3
- STEP ORDER (the reader is a novice cook who prepares everything before cooking, "mise en place"):
  1. "Start first" steps, only if the recipe has a slow task that must begin before the prep (preheating the oven, putting a roast in, soaking, bringing something to room temperature, starting a long marinade). Usually there are none, or one.
  2. Then ALL preparation steps, grouped together, with action "prep". Create a prep step for every ingredient that needs work before cooking, whether the list says so (diced, chopped, sliced, minced, grated, peeled, trimmed, crushed, cubed, etc.) or it is simply implied: onions, garlic, ginger, shallots and root vegetables need peeling; vegetables and herbs need washing; peppers need deseeding; mushrooms need wiping; stalks and tough ends need trimming. Assume nothing is already peeled, washed or trimmed. Never tell the cook to put unpeeled onion, garlic or ginger into a blender or pan. This applies even if the original instructions never mention it. Combine similar work into one step (e.g. "Chop the vegetables" covering the onion, carrot and celery), but give meat/fish their own step. Also include prep that the original instructions do in the middle of cooking (e.g. "meanwhile, chop the parsley") — move it up here. Each prep step uses refs with the quantity.
  3. Then the cooking steps, in order. Cooking steps must NOT repeat prep work; they refer to the ingredient as already prepared (e.g. "Brown the {beef}" not "Dice and brown the beef").
  4. Finally serving/finishing steps.
  Mark prep steps for garnish-only ingredients essential: false.
- Return ONLY the raw JSON object — no markdown code fences, no explanation

Recipe to convert:
${recipeText}`;

	const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
		method: 'POST',
		headers: {
			'x-api-key': getApiKey(),
			'anthropic-version': '2023-06-01',
			'content-type': 'application/json'
		},
		body: JSON.stringify({
			model: 'claude-haiku-4-5',
			max_tokens: 8192,
			messages: [{ role: 'user', content: prompt }]
		})
	});

	if (!claudeRes.ok) {
		const err = await claudeRes.text();
		throw error(500, `Claude API error: ${err}`);
	}

	const claudeData = await claudeRes.json() as { content: { text: string }[] };
	let output = claudeData.content[0].text.trim();

	// Strip markdown fences if present
	output = output.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');

	let parsed: Record<string, unknown>;
	try {
		parsed = JSON.parse(output);
	} catch {
		throw error(500, 'Claude returned invalid JSON. Try again.');
	}

	// Wrap flat ingredients array into level structure so existing UI works
	if (Array.isArray(parsed.ingredients)) {
		parsed.ingredients = {
			simple: parsed.ingredients,
			standard: parsed.ingredients,
			premium: parsed.ingredients
		};
	}

	return parsed;
}

export function describeRecipe(r: Recipe): string {
	const ings = r.ingredients?.standard ?? [];
	const steps = r.steps?.standard ?? [];
	return [
		`Name: ${r.title}`,
		`Description: ${r.subtitle}`,
		`Servings: ${r.serves}`,
		`\nIngredients:\n${ings.map(i => `- ${i.qty} ${i.name}`).join('\n')}`,
		`\nInstructions:\n${steps.map((st, n) => `${n + 1}. ${(st.instructions ?? [st.text ?? '']).join(' ').replace(/\{([^}]+)\}/g, (_, id) => ings.find(i => i.id === id)?.name ?? id)}`).join('\n')}`,
	].join('\n');
}
