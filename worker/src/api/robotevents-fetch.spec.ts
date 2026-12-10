import { generateRoomId } from '@judgesroom.com/protocol/src/room-id';
import { describe, expect, it } from 'vitest';
import type { RoomApiNamespace } from './room-api';
import { handleRobotEventsFetch, type RobotEventsFetchStub } from './robotevents-fetch';
import { importRoomApiTokenSealKey, mintRoomApiTokenSeal } from '../room-api-token-seal';

const EVENT_ID = 58288;
const DIVISION_ID = 1;
const SEAL_KEY = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');
const ROOM_TOKEN = 'room-vex-events-api-token';

function post(body: Record<string, unknown>, origin?: string): Request {
	const headers = new Headers({ 'content-type': 'application/json' });
	if (origin) headers.set('Origin', origin);
	return new Request('https://judgesroom.com/api/v1/robotevents/fetch', {
		method: 'POST',
		headers,
		body: JSON.stringify({ resources: ['teams'], ...body })
	});
}

function namespace(
	authenticated: boolean,
	seen: { roomId?: string; calls: string[] },
	token = ROOM_TOKEN
): RoomApiNamespace<RobotEventsFetchStub> {
	return {
		idFromString() {
			return {};
		},
		idFromName(name: string) {
			seen.roomId = name;
			return { name };
		},
		get() {
			return {
				async isAuthenticated(auth: string) {
					seen.calls.push(`isAuthenticated:${auth}`);
					return authenticated;
				},
				async getRoomRobotEventsApiToken() {
					seen.calls.push('getRoomRobotEventsApiToken');
					return token;
				}
			};
		}
	};
}

describe('POST /api/v1/robotevents/fetch', () => {
	it('rejects the room auth method while a seal key is set, and does not call the room', async () => {
		const seen = { calls: [] as string[] };
		const roomId = generateRoomId();
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId, eventId: EVENT_ID, divisionId: DIVISION_ID }),
			{ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY },
			namespace(true, seen)
		);
		expect(response.status).toBe(409);
		await expect(response.json()).resolves.toEqual({ error: 'seal_required' });
		expect(seen.calls).toEqual([]);
	});

	it('opens a seal and stops before fetching, without returning the token', async () => {
		const key = (await importRoomApiTokenSealKey(SEAL_KEY))!;
		const sealToken = await mintRoomApiTokenSeal(key, { roomId: generateRoomId(), roomApiToken: ROOM_TOKEN, issuedAt: Date.now() });
		const seen = { calls: [] as string[] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken, eventId: EVENT_ID, divisionId: DIVISION_ID }),
			{ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY },
			namespace(true, seen)
		);
		expect(response.status).toBe(501);
		const text = await response.text();
		expect(JSON.parse(text)).toEqual({ error: 'not_implemented' });
		expect(text.includes(ROOM_TOKEN)).toBe(false);
		expect(seen.calls).toEqual([]);
	});

	it('rejects a seal that does not open', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken: 'not-a-seal', eventId: EVENT_ID, divisionId: DIVISION_ID }),
			{ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY },
			namespace(true, { calls: [] })
		);
		expect(response.status).toBe(401);
		await expect(response.json()).resolves.toEqual({ error: 'invalid_seal' });
	});

	it('rejects a seal key that is not 32 bytes', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken: 'token', eventId: EVENT_ID, divisionId: DIVISION_ID }),
			{ ROOM_API_TOKEN_SEAL_KEY: 'not-a-key' },
			namespace(true, { calls: [] })
		);
		expect(response.status).toBe(500);
		await expect(response.json()).resolves.toEqual({ error: 'seal_key_invalid' });
	});

	it('rejects the seal auth method when no seal key is set', async () => {
		const seen = { calls: [] as string[] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken: 'token', eventId: EVENT_ID, divisionId: DIVISION_ID }),
			{},
			namespace(true, seen)
		);
		expect(response.status).toBe(409);
		await expect(response.json()).resolves.toEqual({ error: 'room_required' });
		expect(seen.calls).toEqual([]);
	});

	it('asks the room and stops before fetching, without returning the token', async () => {
		const roomId = generateRoomId();
		const seen: { roomId?: string; calls: string[] } = { calls: [] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId, eventId: EVENT_ID, divisionId: DIVISION_ID }),
			{},
			namespace(true, seen)
		);
		expect(response.status).toBe(501);
		const text = await response.text();
		expect(JSON.parse(text)).toEqual({ error: 'not_implemented' });
		expect(text.includes(ROOM_TOKEN)).toBe(false);
		expect(seen.roomId).toBe(roomId);
		expect(seen.calls).toEqual(['isAuthenticated:', 'getRoomRobotEventsApiToken']);
	});

	it('rejects a room that is not authenticated and does not read the token', async () => {
		const seen = { calls: [] as string[] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId: generateRoomId(), eventId: EVENT_ID, divisionId: DIVISION_ID, authToken: 'not-a-tokenx' }),
			{ ROOM_API_TOKEN_SEAL_KEY: '   ' },
			namespace(false, seen)
		);
		expect(response.status).toBe(401);
		await expect(response.json()).resolves.toEqual({ error: 'unauthorized' });
		expect(seen.calls).toEqual(['isAuthenticated:not-a-tokenx']);
	});

	it('rejects a body that is not a fetch request', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', resources: undefined }),
			{ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY },
			namespace(true, { calls: [] })
		);
		expect(response.status).toBe(400);
	});

	it('rejects an empty or unknown resource list', async () => {
		const rooms = namespace(true, { calls: [] });
		const base = { authMethod: 'seal', sealToken: 'token', eventId: EVENT_ID, divisionId: DIVISION_ID };
		const empty = await handleRobotEventsFetch(post({ ...base, resources: [] }), { ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }, rooms);
		expect(empty.status).toBe(400);
		const unknown = await handleRobotEventsFetch(post({ ...base, resources: ['awards'] }), { ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }, rooms);
		expect(unknown.status).toBe(400);
	});
});
