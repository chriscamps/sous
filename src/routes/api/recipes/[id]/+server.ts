import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteImported } from '../../../../lib/server/store.js';

export const DELETE: RequestHandler = ({ params }) => {
	if (!deleteImported(params.id)) throw error(404, 'Recipe not found');
	return json({ ok: true });
};
