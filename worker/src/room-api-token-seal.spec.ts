import { generateRoomId } from '@judgesroom.com/protocol/src/room-id';
import { describe, expect, it } from 'vitest';
import {
	ROOM_API_TOKEN_SEAL_CLOCK_SKEW_MS,
	ROOM_API_TOKEN_SEAL_TTL_MS,
	importRoomApiTokenSealKey,
	mintRoomApiTokenSeal,
	mintRoomApiTokenSealFromEnv,
	openRoomApiTokenSeal,
	openRoomApiTokenSealFromEnv,
	type RoomApiTokenSeal
} from './room-api-token-seal';

const NOW = 1_700_000_000_000;

function sealKeyMaterial(byte: number): string {
	return Buffer.from(new Uint8Array(32).fill(byte)).toString('base64');
}

function sample(roomApiToken: string): RoomApiTokenSeal {
	return { roomId: generateRoomId(), roomApiToken, issuedAt: NOW };
}

describe('room API token seal', () => {
	it('round-trips a VEX Events API Token and an empty token', async () => {
		const key = await importRoomApiTokenSealKey(sealKeyMaterial(7));
		expect(key).not.toBeNull();
		for (const roomApiToken of ['', 'room-token', 'aaa.bbb.ccc']) {
			const seal = sample(roomApiToken);
			const token = await mintRoomApiTokenSeal(key!, seal);
			expect(token.includes('.')).toBe(false);
			await expect(openRoomApiTokenSeal(key!, token, NOW)).resolves.toEqual(seal);
		}
	});

	it('uses a fresh IV for the same plaintext', async () => {
		const key = (await importRoomApiTokenSealKey(sealKeyMaterial(1)))!;
		const seal = sample('room-token');
		const first = await mintRoomApiTokenSeal(key, seal);
		const second = await mintRoomApiTokenSeal(key, seal);
		expect(first).not.toBe(second);
	});

	it('accepts standard and url-safe key material', async () => {
		const bytes = new Uint8Array(32);
		crypto.getRandomValues(bytes);
		const standard = Buffer.from(bytes).toString('base64');
		const url = standard.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
		const fromStandard = await importRoomApiTokenSealKey(standard);
		const fromUrl = await importRoomApiTokenSealKey(`  ${url}  `);
		expect(fromStandard).not.toBeNull();
		expect(fromUrl).not.toBeNull();
		const seal = sample('room-token');
		const token = await mintRoomApiTokenSeal(fromStandard!, seal);
		await expect(openRoomApiTokenSeal(fromUrl!, token, NOW)).resolves.toEqual(seal);
	});

	it('rejects a secret that is not 32 bytes', async () => {
		await expect(importRoomApiTokenSealKey('')).resolves.toBeNull();
		await expect(importRoomApiTokenSealKey(Buffer.from('short').toString('base64'))).resolves.toBeNull();
		await expect(mintRoomApiTokenSealFromEnv({ ROOM_API_TOKEN_SEAL_KEY: '   ' }, sample(''))).resolves.toBeNull();
		await expect(mintRoomApiTokenSealFromEnv({ ROOM_API_TOKEN_SEAL_KEY: 'not-a-key' }, sample(''))).rejects.toThrow(
			/ROOM_API_TOKEN_SEAL_KEY/
		);
	});

	it('mints from the env secret and opens with it', async () => {
		const env = { ROOM_API_TOKEN_SEAL_KEY: sealKeyMaterial(9) };
		const seal = sample('room-token');
		const token = await mintRoomApiTokenSealFromEnv(env, seal);
		expect(token).toEqual(expect.any(String));
		await expect(openRoomApiTokenSealFromEnv(env, token!, NOW)).resolves.toEqual(seal);
		await expect(openRoomApiTokenSealFromEnv({}, token!, NOW)).resolves.toBeNull();
	});

	it('rejects another key, a flipped token, and a bad timestamp', async () => {
		const key = (await importRoomApiTokenSealKey(sealKeyMaterial(3)))!;
		const other = (await importRoomApiTokenSealKey(sealKeyMaterial(4)))!;
		const seal = sample('room-token');
		const token = await mintRoomApiTokenSeal(key, seal);
		await expect(openRoomApiTokenSeal(other, token, NOW)).resolves.toBeNull();

		const flipped = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
		await expect(openRoomApiTokenSeal(key, flipped, NOW)).resolves.toBeNull();
		await expect(openRoomApiTokenSeal(key, 'not a token', NOW)).resolves.toBeNull();
		await expect(openRoomApiTokenSeal(key, token, NOW + ROOM_API_TOKEN_SEAL_TTL_MS)).resolves.toEqual(seal);
		await expect(openRoomApiTokenSeal(key, token, NOW + ROOM_API_TOKEN_SEAL_TTL_MS + 1)).resolves.toBeNull();
		await expect(openRoomApiTokenSeal(key, token, NOW - ROOM_API_TOKEN_SEAL_CLOCK_SKEW_MS)).resolves.toEqual(seal);
		await expect(openRoomApiTokenSeal(key, token, NOW - ROOM_API_TOKEN_SEAL_CLOCK_SKEW_MS - 1)).resolves.toBeNull();
	});

	it('refuses to mint an invalid room id or a huge VEX Events API Token', async () => {
		const key = (await importRoomApiTokenSealKey(sealKeyMaterial(5)))!;
		await expect(mintRoomApiTokenSeal(key, { roomId: 'short', roomApiToken: '', issuedAt: NOW })).rejects.toThrow(/room id/);
		await expect(mintRoomApiTokenSeal(key, { roomId: generateRoomId(), roomApiToken: 'k'.repeat(2049), issuedAt: NOW })).rejects.toThrow(
			/VEX Events API Token/
		);
	});
});
