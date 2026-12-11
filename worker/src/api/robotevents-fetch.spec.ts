import { downloadRobotEventsResources } from '@judgesroom.com/robotevents/src/download';
import { generateRoomId } from '@judgesroom.com/protocol/src/room-id';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { importRoomApiTokenSealKey, mintRoomApiTokenSeal, openRoomApiTokenSealFromEnv } from '../room-api-token-seal';
import type { RoomApiNamespace } from './room-api';
import {
	decideRobotEventsRefetch,
	handleRobotEventsFetch,
	privateTokenPool,
	RobotEventsRateLimitError,
	selectPrivateToken,
	serverTokenFetch,
	type RobotEventsFetchEnv,
	type RobotEventsFetchStub
} from './robotevents-fetch';

const seen = vi.hoisted(() => ({ tokens: [] as string[], limited: [] as boolean[] }));

vi.mock('events.vex', () => ({
	Client(options: { authorization: { token: string }; request?: { fetch?: unknown } }) {
		seen.tokens.push(options.authorization.token);
		seen.limited.push(Boolean(options.request?.fetch));
		return {};
	}
}));

vi.mock('@judgesroom.com/robotevents/src/download', () => ({
	downloadRobotEventsResources: vi.fn(async () => ({ teams: [{ number: '1A', grade: 'Middle School' }] }))
}));

const LISTS = { teams: [{ number: '1A', grade: 'Middle School' as const }] };
const SERVER_TOKEN = 'server-vex-events-api-token';

function limiter(success: boolean): RobotEventsFetchEnv['ROBOTEVENTS_LIMITER'] {
	return {
		async limit() {
			return { success };
		}
	};
}

function fetchEnv(env: Partial<RobotEventsFetchEnv> = {}): RobotEventsFetchEnv {
	return {
		ROBOTEVENTS_LIMITER: limiter(true),
		ROBOTEVENTS_ROOM_LIMITER: limiter(true),
		...env
	};
}

async function sealWith(roomApiToken: string) {
	const key = (await importRoomApiTokenSealKey(SEAL_KEY))!;
	return mintRoomApiTokenSeal(key, { roomId: generateRoomId(), roomApiToken, issuedAt: Date.now() });
}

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

describe('decideRobotEventsRefetch', () => {
	it('uses the client pool when the room has no token and the private pool is empty', async () => {
		await expect(decideRobotEventsRefetch({ PRIVATE_ROBOTEVENTS_TOKENS: ' , ' }, generateRoomId(), '  ')).resolves.toEqual({
			method: 'client'
		});
	});

	it('uses room auth when a private pool is set and this process has no seal key', async () => {
		await expect(decideRobotEventsRefetch({ PRIVATE_ROBOTEVENTS_TOKENS: ' token-a, token-b ' }, generateRoomId(), '')).resolves.toEqual({
			method: 'server',
			authMethod: 'room'
		});
	});

	it('seals the room token and ignores the private pool when the room has BYOT', async () => {
		const roomId = generateRoomId();
		const env = { ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY, PRIVATE_ROBOTEVENTS_TOKENS: 'pool-token' };
		const instruction = await decideRobotEventsRefetch(env, roomId, ' room-token ');
		expect(instruction.method).toBe('server');
		if (instruction.method !== 'server' || instruction.authMethod !== 'seal') throw new Error('expected a seal');
		await expect(openRoomApiTokenSealFromEnv(env, instruction.sealToken, Date.now())).resolves.toMatchObject({
			roomId,
			roomApiToken: 'room-token'
		});
	});

	it('seals a room without BYOT when that room uses the private pool', async () => {
		const roomId = generateRoomId();
		const env = { ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY, PRIVATE_ROBOTEVENTS_TOKENS: 'pool-token' };
		const instruction = await decideRobotEventsRefetch(env, roomId, '');
		if (instruction.method !== 'server' || instruction.authMethod !== 'seal') throw new Error('expected a seal');
		await expect(openRoomApiTokenSealFromEnv(env, instruction.sealToken, Date.now())).resolves.toMatchObject({
			roomId,
			roomApiToken: ''
		});
	});
});

describe('POST /api/v1/robotevents/fetch', () => {
	beforeEach(() => {
		seen.tokens.length = 0;
		seen.limited.length = 0;
		vi.mocked(downloadRobotEventsResources).mockReset();
		vi.mocked(downloadRobotEventsResources).mockResolvedValue(LISTS);
	});

	it('rejects the room auth method while a seal key is set, and does not call the room', async () => {
		const seen = { calls: [] as string[] };
		const roomId = generateRoomId();
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId, eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }),
			namespace(true, seen)
		);
		expect(response.status).toBe(409);
		await expect(response.json()).resolves.toEqual({ error: 'seal_required' });
		expect(seen.calls).toEqual([]);
	});

	it('opens a seal and returns the resources without returning the token or calling the room', async () => {
		const key = (await importRoomApiTokenSealKey(SEAL_KEY))!;
		const sealToken = await mintRoomApiTokenSeal(key, {
			roomId: generateRoomId(),
			roomApiToken: ROOM_TOKEN,
			issuedAt: Date.now()
		});
		const calls = { calls: [] as string[] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken, eventId: EVENT_ID, divisionId: DIVISION_ID, resources: ['teams', 'rankings'] }),
			fetchEnv({
				ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY,
				PRIVATE_ROBOTEVENTS_TOKENS: SERVER_TOKEN
			}),
			namespace(true, calls)
		);
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(JSON.parse(text)).toEqual(LISTS);
		expect(text.includes(ROOM_TOKEN)).toBe(false);
		expect(text.includes(SERVER_TOKEN)).toBe(false);
		expect(calls.calls).toEqual([]);
		expect(seen.tokens).toEqual([ROOM_TOKEN]);
		expect(seen.limited).toEqual([true]);
		expect(vi.mocked(downloadRobotEventsResources).mock.calls[0]?.[3]).toEqual(['teams', 'rankings']);
	});

	it('rejects a seal that does not open', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken: 'not-a-seal', eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }),
			namespace(true, { calls: [] })
		);
		expect(response.status).toBe(401);
		await expect(response.json()).resolves.toEqual({ error: 'invalid_seal' });
	});

	it('rejects a seal key that is not 32 bytes', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken: 'token', eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: 'not-a-key' }),
			namespace(true, { calls: [] })
		);
		expect(response.status).toBe(500);
		await expect(response.json()).resolves.toEqual({ error: 'seal_key_invalid' });
	});

	it('rejects the seal auth method when no seal key is set', async () => {
		const seen = { calls: [] as string[] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken: 'token', eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv(),
			namespace(true, seen)
		);
		expect(response.status).toBe(409);
		await expect(response.json()).resolves.toEqual({ error: 'room_required' });
		expect(seen.calls).toEqual([]);
	});

	it('asks the room and returns the resources without returning the token', async () => {
		const roomId = generateRoomId();
		const calls: { roomId?: string; calls: string[] } = { calls: [] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId, eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ PRIVATE_ROBOTEVENTS_TOKENS: SERVER_TOKEN }),
			namespace(true, calls)
		);
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(JSON.parse(text)).toEqual(LISTS);
		expect(text.includes(ROOM_TOKEN)).toBe(false);
		expect(calls.roomId).toBe(roomId);
		expect(calls.calls).toEqual(['isAuthenticated:', 'getRoomRobotEventsApiToken']);
		expect(seen.tokens).toEqual([ROOM_TOKEN]);
		expect(seen.limited).toEqual([true]);
	});

	it('uses the private token for a room without BYOT, and counts pages', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId: generateRoomId(), eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ PRIVATE_ROBOTEVENTS_TOKENS: SERVER_TOKEN }),
			namespace(true, { calls: [] }, '')
		);
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(text.includes(SERVER_TOKEN)).toBe(false);
		expect(seen.tokens).toEqual([SERVER_TOKEN]);
		expect(seen.limited).toEqual([true]);
	});

	it('tells the client to fetch when neither token is set', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId: generateRoomId(), eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ PRIVATE_ROBOTEVENTS_TOKENS: '   ' }),
			namespace(true, { calls: [] }, '')
		);
		expect(response.status).toBe(409);
		await expect(response.json()).resolves.toEqual({ error: 'use_client_pool', useClientPool: true });
		expect(seen.tokens).toEqual([]);
		expect(downloadRobotEventsResources).not.toHaveBeenCalled();
	});

	it('returns rate_limited when the server token budget is spent', async () => {
		vi.mocked(downloadRobotEventsResources).mockRejectedValueOnce(new RobotEventsRateLimitError());
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId: generateRoomId(), eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ PRIVATE_ROBOTEVENTS_TOKENS: SERVER_TOKEN, ROBOTEVENTS_LIMITER: limiter(false) }),
			namespace(true, { calls: [] }, '')
		);
		expect(response.status).toBe(429);
		await expect(response.json()).resolves.toEqual({ error: 'rate_limited' });
	});

	it('returns upstream_failed without the token when VEX Events fails', async () => {
		vi.mocked(downloadRobotEventsResources).mockRejectedValueOnce(new Error(`Failed to get event joined teams ${ROOM_TOKEN}`));
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', sealToken: await sealWith(ROOM_TOKEN), eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }),
			namespace(true, { calls: [] })
		);
		expect(response.status).toBe(502);
		const text = await response.text();
		expect(JSON.parse(text)).toEqual({ error: 'upstream_failed' });
		expect(text.includes(ROOM_TOKEN)).toBe(false);
	});

	it('rejects a room that is not authenticated and does not read the token', async () => {
		const seen = { calls: [] as string[] };
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId: generateRoomId(), eventId: EVENT_ID, divisionId: DIVISION_ID, authToken: 'not-a-tokenx' }),
			fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: '   ' }),
			namespace(false, seen)
		);
		expect(response.status).toBe(401);
		await expect(response.json()).resolves.toEqual({ error: 'unauthorized' });
		expect(seen.calls).toEqual(['isAuthenticated:not-a-tokenx']);
	});

	it('rejects a body that is not a fetch request', async () => {
		const response = await handleRobotEventsFetch(
			post({ authMethod: 'seal', resources: undefined }),
			fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }),
			namespace(true, { calls: [] })
		);
		expect(response.status).toBe(400);
	});

	it('counts each upstream page against the room, and against the private token when that token is used', async () => {
		const roomId = generateRoomId();
		const keys: string[] = [];
		const recording = {
			async limit(options: { key: string }) {
				keys.push(options.key);
				return { success: true };
			}
		};
		const upstream = vi.fn(async () => new Response(null, { status: 204 }));
		vi.stubGlobal('fetch', upstream);
		try {
			const byot = serverTokenFetch({ roomId, roomLimiter: recording });
			await byot('https://events.vex.com/api/v2/events/1/teams');
			const shared = serverTokenFetch({ roomId, roomLimiter: recording, privateLimiter: recording });
			await shared('https://events.vex.com/api/v2/events/1/teams');
		} finally {
			vi.unstubAllGlobals();
		}
		expect(keys).toEqual([roomId, roomId, 'robotevents']);
		expect(upstream).toHaveBeenCalledTimes(2);
	});

	it('stops an upstream page when the room or the private token is over its limit', async () => {
		const roomId = generateRoomId();
		const privateKeys: string[] = [];
		const upstream = vi.fn(async () => new Response(null, { status: 204 }));
		vi.stubGlobal('fetch', upstream);
		try {
			const roomSpent = serverTokenFetch({
				roomId,
				roomLimiter: limiter(false),
				privateLimiter: {
					async limit(options) {
						privateKeys.push(options.key);
						return { success: true };
					}
				}
			});
			await expect(roomSpent('https://events.vex.com/api/v2/events/1/teams')).rejects.toBeInstanceOf(RobotEventsRateLimitError);

			const privateSpent = serverTokenFetch({
				roomId,
				roomLimiter: limiter(true),
				privateLimiter: limiter(false)
			});
			await expect(privateSpent('https://events.vex.com/api/v2/events/1/teams')).rejects.toBeInstanceOf(RobotEventsRateLimitError);
		} finally {
			vi.unstubAllGlobals();
		}
		expect(privateKeys).toEqual([]);
		expect(upstream).not.toHaveBeenCalled();
	});

	it('splits the private token pool and keeps one token for a room', async () => {
		expect(privateTokenPool(' token-a, ,token-b ')).toEqual(['token-a', 'token-b']);
		expect(privateTokenPool(' , ')).toEqual([]);

		const pool = ['token-a', 'token-b'];
		const roomId = generateRoomId();
		const selected = selectPrivateToken(roomId, pool);
		expect(selected).toBeDefined();
		expect(selectPrivateToken(roomId, pool)).toEqual(selected);

		const response = await handleRobotEventsFetch(
			post({ authMethod: 'room', roomId, eventId: EVENT_ID, divisionId: DIVISION_ID }),
			fetchEnv({ PRIVATE_ROBOTEVENTS_TOKENS: ' token-a, ,token-b ' }),
			namespace(true, { calls: [] }, '')
		);
		expect(response.status).toBe(200);
		expect(seen.tokens).toEqual([selected]);
	});

	it('rejects empty or unknown resources', async () => {
		const rooms = namespace(true, { calls: [] });
		const base = { authMethod: 'seal', sealToken: 'token', eventId: EVENT_ID, divisionId: DIVISION_ID };
		const empty = await handleRobotEventsFetch(post({ ...base, resources: [] }), fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }), rooms);
		expect(empty.status).toBe(400);
		const unknown = await handleRobotEventsFetch(
			post({ ...base, resources: ['awards'] }),
			fetchEnv({ ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY }),
			rooms
		);
		expect(unknown.status).toBe(400);
	});
});
