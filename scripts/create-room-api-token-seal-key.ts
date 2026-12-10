/**
 * Print a ROOM_API_TOKEN_SEAL_KEY.
 *
 *   bun run room-api-token-seal-key
 *
 * Copy the value into worker/.dev.vars for local dev. Set production from worker/
 * after copying the value into VALUE. This script does not write the secret.
 */
import { randomBytes } from 'node:crypto';

const value = randomBytes(32).toString('base64');

console.log(value);
console.log();
console.log('Local: add this line to worker/.dev.vars');
console.log(`ROOM_API_TOKEN_SEAL_KEY=${value}`);
console.log();
console.log('Production: from worker/, with the value in VALUE');
console.log('printf %s "$VALUE" | npx wrangler secret put ROOM_API_TOKEN_SEAL_KEY --env production');
