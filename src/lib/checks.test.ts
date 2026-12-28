import test from 'node:test';
import assert from 'node:assert/strict';
import { sayCheckOnce } from './checks.ts';
import type { Recipe, Step } from './recipes.js';

const run = (step: Partial<Step>) => {
	const { instructions, note } = (sayCheckOnce({ steps: { standard: [{ id: 'a', ...step }] } } as unknown as Recipe).steps!.standard as Step[])[0];
	return [instructions, note];
};

test('the sign that chicken is cooked is said once', () => {
	assert.deepEqual(run({ timer: 3600, instructions: ['Cover with a lid.', 'Simmer for 1 hour, until pierced thigh juices run clear.'], note: 'Pierce the thigh with a knife. Pink juices mean undercooked.' }),
		[['Cover with a lid.', 'Simmer for 1 hour, until the juices run clear.'], undefined]);
	assert.deepEqual(run({ timer: 3600, instructions: ['Simmer gently for 1 hour, until juices run clear. Check by piercing the thigh with a knife.'], note: 'If juices are not clear, cook longer.' }),
		[['Simmer gently for 1 hour, until the juices run clear.'], undefined]);
	assert.deepEqual(run({ timer: 3600, instructions: ['Roast for 1 hour, until the juices run clear when the thigh is pierced.'], note: 'The tin is hot.' }),
		[['Roast for 1 hour, until the juices run clear.'], 'The tin is hot.']);
});

test('a check is never lost', () => {
	const own = { instructions: ['Push a knife tip into the {chicken} thigh.', 'Check the juices run clear.', 'Simmer longer if not.'] };
	assert.deepEqual(run(own), [own.instructions, undefined]); // a step of its own, after the wait
	const noSign = { timer: 3600, instructions: ['Simmer for 1 hour.', 'Pierce the thigh with a knife to check it is cooked.'], note: 'Pink juices mean undercooked.' };
	assert.deepEqual(run(noSign), [noSign.instructions, noSign.note]);
	const temperature = { timer: 3600, instructions: ['Roast for 1 hour, until the juices run clear and the thigh reaches 75°C.'] };
	assert.match(String(run(temperature)[0]), /75°C/);
});
