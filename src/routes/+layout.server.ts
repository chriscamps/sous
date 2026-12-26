import type { LayoutServerLoad } from './$types';
import { readImported } from '../lib/server/store.js';
import { splitLongSteps } from '../lib/split.js';

export const load: LayoutServerLoad = () => {
	return { imported: readImported().map(splitLongSteps) };
};
