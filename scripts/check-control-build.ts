/**
 * Confirm the built Control Room Worker targets the intended environment.
 *
 * The SvelteKit adapter selects the Wrangler environment at build time, so
 * deploy must not pass --env again. Run this after `cd control && bun run build`.
 *
 *   CLOUDFLARE_ENV=beta bun run --cwd control build
 *   bun run scripts/check-control-build.ts beta
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = join(ROOT, 'control/.svelte-kit/cloudflare/worker/wrangler.json');

type BuiltWorker = {
	name?: string;
	services?: { service?: string; entrypoint?: string }[];
	vars?: { CONTROL_ACCESS?: string };
};

const env = process.argv[2];
if (env !== 'beta' && env !== 'production') {
	throw new Error('Pass beta or production');
}

const config = JSON.parse(readFileSync(CONFIG, 'utf8')) as BuiltWorker;
const expectedName = env === 'beta' ? 'judgesroom-control-beta' : 'judgesroom-control-production';
const expectedService = env === 'beta' ? 'judgesroom-com-beta' : 'judgesroom-com-production';
const service = config.services?.[0];

if (config.name !== expectedName) {
	throw new Error(`worker name ${config.name}`);
}
if (service?.service !== expectedService || service?.entrypoint !== 'RoomAdmin') {
	throw new Error(`service binding ${service?.service} ${service?.entrypoint}`);
}
if (config.vars?.CONTROL_ACCESS !== 'required') {
	throw new Error('Cloudflare Access is not required');
}
