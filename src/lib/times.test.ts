import test from 'node:test';
import assert from 'node:assert/strict';
import { statesTime, tidyTimer } from './times.ts';

test('timers are round numbers', () => {
	assert.deepEqual([1050, 750, 1200, 720, 90, 60].map(tidyTimer), [900, 600, 1200, 720, 90, 60]);
});

test('knows when a step already gives its time', () => {
	for (const s of ['Cook for 10 minutes.', 'Rest 15min.', 'Leave for an hour.', 'Fry for 30 seconds.']) assert.ok(statesTime(s), s);
	for (const s of ['Cook until soft and golden.', 'Add the minced beef.', 'Heat a second pan.']) assert.ok(!statesTime(s), s);
});
