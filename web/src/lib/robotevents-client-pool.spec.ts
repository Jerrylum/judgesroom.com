import { describe, expect, it } from 'vitest';
import { generateRoomId } from '@judgesroom.com/protocol/src/room-id';
import { ROBOTEVENTS_CLIENT_TOKENS, selectClientToken } from './robotevents-client-pool';

describe('RobotEvents client token pool', () => {
	it('keeps one token for a room', () => {
		const pool = ['token-a', 'token-b', 'token-c'];
		const roomId = generateRoomId();
		const selected = selectClientToken(roomId, pool);
		expect(selected).toBeDefined();
		expect(pool).toContain(selected);
		expect(selectClientToken(roomId, pool)).toEqual(selected);
	});

	it('returns undefined for an empty pool', () => {
		expect(selectClientToken(generateRoomId(), [])).toBeUndefined();
	});

	it('selects a token from the public pool', () => {
		const selected = selectClientToken(generateRoomId(), ROBOTEVENTS_CLIENT_TOKENS);
		expect(ROBOTEVENTS_CLIENT_TOKENS).toContain(selected);
	});
});
