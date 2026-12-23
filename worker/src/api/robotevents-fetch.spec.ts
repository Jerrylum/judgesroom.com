import { downloadRobotEventsResources } from '@judgesroom.com/robotevents/src/download';
import { generateRoomId } from '@judgesroom.com/protocol/src/room-id';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	downloadRobotEventsForRoom,
	privateTokenPool,
	RobotEventsRateLimitError,
	selectPrivateToken,
	serverTokenFetch,
	usesServerRobotEventsDownload,
	type RobotEventsFetchEnv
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

const SERVER_TOKEN = 'server-vex-events-api-token';
const ROOM_TOKEN = 'room-vex-events-api-token';
const EVENT_ID = 58288;
const DIVISION_ID = 1;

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

describe('usesServerRobotEventsDownload', () => {
	it('uses the client pool when the room has no token and the private pool is empty', () => {
		expect(usesServerRobotEventsDownload({ PRIVATE_ROBOTEVENTS_TOKENS: ' , ' }, '  ')).toBe(false);
	});

	it('uses the server when a private pool is set', () => {
		expect(usesServerRobotEventsDownload({ PRIVATE_ROBOTEVENTS_TOKENS: ' token-a, token-b ' }, '')).toBe(true);
	});

	it('uses the server when the room has its own token', () => {
		expect(usesServerRobotEventsDownload({}, ' room-token ')).toBe(true);
	});
});

describe('private token pool', () => {
	it('drops blank entries', () => {
		expect(privateTokenPool(' token-a, , token-b ')).toEqual(['token-a', 'token-b']);
	});

	it('always selects the same pool token for one room', () => {
		const roomId = generateRoomId();
		expect(selectPrivateToken(roomId, ['token-a', 'token-b'])).toBe(selectPrivateToken(roomId, ['token-a', 'token-b']));
	});
});

describe('serverTokenFetch', () => {
	it('counts a pool page against the room and the shared pool', async () => {
		const keys: string[] = [];
		const fetchMock = vi.fn(async () => new Response('ok'));
		vi.stubGlobal('fetch', fetchMock);
		const limited = serverTokenFetch({
			roomId: 'room-1',
			roomLimiter: {
				async limit({ key }) {
					keys.push(key);
					return { success: true };
				}
			},
			privateLimiter: {
				async limit({ key }) {
					keys.push(key);
					return { success: true };
				}
			}
		});
		await limited('https://events.vex.com');
		expect(keys).toEqual(['room-1', 'robotevents']);
		vi.unstubAllGlobals();
	});

	it('throws when the room limit is exhausted', async () => {
		const limited = serverTokenFetch({
			roomId: 'room-1',
			roomLimiter: limiter(false)
		});
		await expect(limited('https://events.vex.com')).rejects.toBeInstanceOf(RobotEventsRateLimitError);
	});
});

describe('downloadRobotEventsForRoom', () => {
	beforeEach(() => {
		seen.tokens = [];
		seen.limited = [];
		vi.mocked(downloadRobotEventsResources).mockClear();
	});

	it('downloads with the room token when one is saved', async () => {
		await expect(
			downloadRobotEventsForRoom(fetchEnv({ PRIVATE_ROBOTEVENTS_TOKENS: SERVER_TOKEN }), 'room-1', ROOM_TOKEN, EVENT_ID, DIVISION_ID, [
				'teams'
			])
		).resolves.toEqual({ teams: [{ number: '1A', grade: 'Middle School' }] });
		expect(seen.tokens).toEqual([ROOM_TOKEN]);
	});

	it('downloads with the private pool when the room has no token', async () => {
		await downloadRobotEventsForRoom(fetchEnv({ PRIVATE_ROBOTEVENTS_TOKENS: SERVER_TOKEN }), 'room-1', '', EVENT_ID, DIVISION_ID, [
			'teams'
		]);
		expect(seen.tokens).toEqual([SERVER_TOKEN]);
	});

	it('refuses to download when neither token is available', async () => {
		await expect(downloadRobotEventsForRoom(fetchEnv(), 'room-1', '', EVENT_ID, DIVISION_ID, ['teams'])).rejects.toThrow(
			/No VEX Events API Token/
		);
	});
});
