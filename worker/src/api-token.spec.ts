import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeApiToken, encodeApiToken, generateApiKeyId } from './api-token';

/**
 * Miniflare's copy of the workerd idFromName construction.
 * HMAC-SHA256 under a namespace key. The name is an input, not part of the hex.
 */
function durableObjectIdFromName(uniqueKey: string, name: string): string {
	const key = createHash('sha256').update(uniqueKey).digest();
	const nameHmac = createHmac('sha256', key).update(name).digest().subarray(0, 16);
	const mac = createHmac('sha256', key).update(nameHmac).digest().subarray(0, 16);
	return Buffer.concat([nameHmac, mac]).toString('hex');
}

describe('API token', () => {
	const roomId = 'Ab3-_xY9QRstuvW012';

	it('stores the durable object id hex and not the room id or id.name', () => {
		const hex = durableObjectIdFromName('WEBSOCKET_HIBERNATION_SERVER', roomId);
		expect(hex).toMatch(/^[0-9a-f]{64}$/);
		expect(hex.includes(roomId)).toBe(false);

		const fromName = { toString: () => hex, name: roomId };
		const token = encodeApiToken(generateApiKeyId(), fromName.toString());
		const decoded = decodeApiToken(token);

		expect(token.includes(roomId)).toBe(false);
		expect(decoded?.durableObjectIdHex).toBe(hex);
		expect(decoded?.durableObjectIdHex.includes(roomId)).toBe(false);
		expect(JSON.stringify(decoded)).not.toContain(roomId);

		const fromString = { toString: () => fromName.toString(), name: undefined };
		expect(fromString.name).toBeUndefined();
		expect(fromString.toString()).toBe(hex);
	});

	it('round-trips version, key id, and object id', () => {
		const keyId = generateApiKeyId();
		const hex = 'cd'.repeat(32);
		const token = encodeApiToken(keyId, hex);
		const decoded = decodeApiToken(token);
		expect(token.startsWith('jr_')).toBe(true);
		expect(decoded?.version).toBe(1);
		expect(decoded?.keyIdHex).toBe(Buffer.from(keyId).toString('hex'));
		expect(decoded?.durableObjectIdHex).toBe(hex);
	});

	it('rejects a token whose version or length was edited', () => {
		const token = encodeApiToken(generateApiKeyId(), 'ab'.repeat(32));
		expect(decodeApiToken(token.slice(0, -2))).toBeNull();
		expect(decodeApiToken('jr_%%%%')).toBeNull();
		expect(decodeApiToken(roomId)).toBeNull();
	});
});
