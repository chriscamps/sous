import type { LayoutServerLoad } from './$types';
import { readImported } from '../lib/server/store.js';
import { splitLongSteps } from '../lib/split.js';
import { sayCheckOnce } from '../lib/checks.js';
import { hideRepeatedAmounts } from '../lib/refs.js';

export const load: LayoutServerLoad = () => {
	return { imported: readImported().map(r => splitLongSteps(hideRepeatedAmounts(sayCheckOnce(r)))) };
};
