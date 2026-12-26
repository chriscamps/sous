import { building } from '$app/env';
import { resume } from './lib/server/push.js';

if (!building) resume();
