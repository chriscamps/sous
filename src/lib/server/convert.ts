import { readFileSync } from 'fs';
import { resolve } from 'path';
import { error } from '@sveltejs/kit';
import type { Recipe } from '../recipes.js';
import { importPrompt } from './prompt.js';
import { normaliseRecipe, unusedIngredients } from './normalise.js';

// Set IMPORT_MODEL on the server to try another model without changing the code
const MODEL = process.env.IMPORT_MODEL || 'claude-sonnet-5-6';
const MAX_TOKENS = 32000; // newer models also spend some of this on thinking

function getApiKey(): string {
	// Try process.env first (production / injected env)
	if (process.env.ANTHROPIC_API_KEY?.startsWith('sk-')) return process.env.ANTHROPIC_API_KEY.trim();
	// Fall back to reading .env directly (local dev)
	try {
		const content = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
		return content.match(/ANTHROPIC_API_KEY=(.+)/)?.[1]?.trim() ?? '';
	} catch { return ''; }
}

export async function convertRecipe(recipeText: string, model = MODEL): Promise<{ recipe: Recipe; usage: unknown; unused: string[] }> {
	let claudeRes: Response;
	try {
		claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
			method: 'POST',
			headers: {
				'x-api-key': getApiKey(),
				'anthropic-version': '2023-06-01',
				'content-type': 'application/json'
			},
			body: JSON.stringify({
				model,
				max_tokens: MAX_TOKENS,
				messages: [{ role: 'user', content: importPrompt(recipeText) }]
			}),
			signal: AbortSignal.timeout(240_000)
		});
	} catch (e) {
		console.error('Conversion request failed', e);
		throw error(502, "Sous couldn't reach the recipe converter. Try again in a minute.");
	}

	if (!claudeRes.ok) {
		const detail = await claudeRes.text();
		console.error('Conversion refused', claudeRes.status, detail);
		if (/credit balance/i.test(detail)) throw error(503, 'Importing is paused: the Anthropic credit has run out.');
		throw error(502, claudeRes.status === 429 || claudeRes.status === 529
			? 'The recipe converter is busy. Try again in a minute.'
			: 'The recipe converter had a problem. Try again in a minute.');
	}

	const claudeData = await claudeRes.json() as { content: { type: string; text?: string }[]; stop_reason: string; usage: unknown };
	console.log('Converted recipe', model, JSON.stringify(claudeData.usage));
	if (claudeData.stop_reason === 'max_tokens') throw error(422, 'This recipe is too long to import in one go. Try pasting one part of it at a time.');

	// Models that think first return other blocks before the text
	const answer = claudeData.content.find(c => c.type === 'text')?.text ?? '';
	const output = answer.slice(answer.lastIndexOf('</plan>') + 1);
	let parsed: Record<string, unknown>;
	try {
		// Ignore anything around the JSON object, such as markdown fences
		parsed = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
	} catch {
		console.error('Unreadable conversion', output.slice(0, 500));
		throw error(502, "The recipe didn't convert properly. Try again.");
	}
	if (parsed.error) throw error(422, "That doesn't look like a full recipe. It needs both ingredients and a method.");

	const recipe = normaliseRecipe(parsed, recipeText);
	if (!recipe.steps!.standard.length || !recipe.ingredients!.standard.length) throw error(502, "The recipe didn't convert properly. Try again.");
	const unused = unusedIngredients(recipe);
	if (unused.length) console.warn('Ingredients no step uses:', recipe.title, unused.map(i => i.name).join(', '));
	return { recipe, usage: claudeData.usage, unused: unused.map(i => i.name) };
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
