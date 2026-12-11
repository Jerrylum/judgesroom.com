import { downloadRobotEventsResources } from '@judgesroom.com/robotevents/src/download';
import type { RobotEventsRefetchInstruction } from '@judgesroom.com/protocol/src/robotevents-cache';
import { RobotEventsFetchRequestSchema, type RobotEventsFetchRequest } from '@judgesroom.com/protocol/src/robotevents-fetch';
import { Client } from 'events.vex';
import { mintRoomApiTokenSealFromEnv, openRoomApiTokenSealFromEnv } from '../room-api-token-seal';
import type { RoomApiNamespace } from './room-api';

/** One count per upstream page that uses any token in the private pool. */
const ROBOTEVENTS_LIMIT_KEY = 'robotevents';

export class RobotEventsRateLimitError extends Error {
	constructor() {
		super('ROBOTEVENTS_RATE_LIMITED');
		this.name = 'RobotEventsRateLimitError';
	}
}

export type RobotEventsFetchEnv = {
	ROOM_API_TOKEN_SEAL_KEY?: string;
	/** Comma-separated private VEX Events API Tokens. A room without BYOT uses one of them. Blank tells the client to fetch itself. */
	PRIVATE_ROBOTEVENTS_TOKENS?: string;
	/** 300 per minute for the whole pool, one count per upstream page. */
	ROBOTEVENTS_LIMITER: RateLimit;
	/** 50 per minute for one room, one count per upstream page. Applies with BYOT and without it. */
	ROBOTEVENTS_ROOM_LIMITER: RateLimit;
};

/**
 * Counts key usage for one upstream page, then performs the request.
 * A page counts against the room. A page that uses the pool counts again on one shared limit, 300 per minute.
 */
export function serverTokenFetch(options: { roomId: string; roomLimiter: RateLimit; privateLimiter?: RateLimit }): typeof fetch {
	return async (input, init) => {
		const room = await options.roomLimiter.limit({ key: options.roomId });
		if (!room.success) throw new RobotEventsRateLimitError();
		if (options.privateLimiter) {
			const { success } = await options.privateLimiter.limit({ key: ROBOTEVENTS_LIMIT_KEY });
			if (!success) throw new RobotEventsRateLimitError();
		}
		return fetch(input, init);
	};
}

/** Splits a comma-separated pool and drops blank entries. */
export function privateTokenPool(value: string | undefined): string[] {
	return (value ?? '')
		.split(',')
		.map((token) => token.trim())
		.filter((token) => token.length > 0);
}

export type RobotEventsRefetchEnv = {
	ROOM_API_TOKEN_SEAL_KEY?: string;
	PRIVATE_ROBOTEVENTS_TOKENS?: string;
};

/**
 * How a browser should perform a refetch.
 * A room with BYOT, or a private pool, uses the server. A seal is minted when this process has a seal key.
 * Otherwise the browser uses its own token pool.
 */
export async function decideRobotEventsRefetch(
	env: RobotEventsRefetchEnv,
	roomId: string,
	roomApiToken: string
): Promise<RobotEventsRefetchInstruction> {
	const roomToken = roomApiToken.trim();
	const poolToken = roomToken ? undefined : selectPrivateToken(roomId, privateTokenPool(env.PRIVATE_ROBOTEVENTS_TOKENS));
	if (!roomToken && !poolToken) {
		return { method: 'client' };
	}
	const sealToken = await mintRoomApiTokenSealFromEnv(env, { roomId, roomApiToken: roomToken, issuedAt: Date.now() });
	if (sealToken) {
		return { method: 'server', authMethod: 'seal', sealToken };
	}
	return { method: 'server', authMethod: 'room' };
}

/** The same room id always selects the same token. */
export function selectPrivateToken(roomId: string, pool: readonly string[]): string | undefined {
	if (pool.length === 0) return undefined;
	let hash = 0;
	for (let i = 0; i < roomId.length; i++) {
		hash = Math.imul(hash, 31) + roomId.charCodeAt(i);
	}
	return pool[(hash >>> 0) % pool.length];
}

export interface RobotEventsFetchStub {
	isAuthenticated(auth: string): Promise<boolean>;
	getRoomRobotEventsApiToken(): Promise<string>;
}

export const ROBOT_EVENTS_FETCH_CORS_METHODS = 'POST, OPTIONS';

/**
 * POST /api/v1/robotevents/fetch.
 * A seal key accepts only authMethod `seal` and does not call the room. No seal key accepts only authMethod `room`.
 * `resources` names which resources to fetch. A room may bring its own VEX Events API Token (BYOT). A room without BYOT uses one token from `PRIVATE_ROBOTEVENTS_TOKENS`, chosen from the room id.
 * Each upstream page counts against that room, 50 per minute. A page that uses the pool also counts against the shared pool limit, 300 per minute.
 * When neither token is set, the response tells the client to fetch itself.
 * `parsedBody` is set when OpenAPI already read the request body.
 */
export async function handleRobotEventsFetch(
	request: Request,
	env: RobotEventsFetchEnv,
	namespace: RoomApiNamespace<RobotEventsFetchStub>,
	parsedBody?: unknown
): Promise<Response> {
	let body = parsedBody;
	if (body === undefined) {
		try {
			body = await request.json();
		} catch {
			return json(request, { error: 'invalid_request' }, 400);
		}
	}
	const parsed = RobotEventsFetchRequestSchema.safeParse(body);
	if (!parsed.success) {
		return json(request, { error: 'invalid_request' }, 400);
	}

	const sealKey = env.ROOM_API_TOKEN_SEAL_KEY?.trim() ?? '';
	if (sealKey) {
		return handleSealAuthenticatedFetch(request, env, sealKey, parsed.data);
	}
	return handleRoomAuthenticatedFetch(request, env, namespace, parsed.data);
}

async function handleSealAuthenticatedFetch(
	request: Request,
	env: RobotEventsFetchEnv,
	sealKey: string,
	body: RobotEventsFetchRequest
): Promise<Response> {
	if (body.authMethod !== 'seal') {
		return json(request, { error: 'seal_required' }, 409);
	}
	let seal;
	try {
		seal = await openRoomApiTokenSealFromEnv({ ROOM_API_TOKEN_SEAL_KEY: sealKey }, body.sealToken, Date.now());
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('ROOM_API_TOKEN_SEAL_KEY')) {
			return json(request, { error: 'seal_key_invalid' }, 500);
		}
		throw error;
	}
	if (!seal) {
		return json(request, { error: 'invalid_seal' }, 401);
	}
	return fetchRobotEventsResources(request, env, seal.roomId, seal.roomApiToken, body);
}

async function handleRoomAuthenticatedFetch(
	request: Request,
	env: RobotEventsFetchEnv,
	namespace: RoomApiNamespace<RobotEventsFetchStub>,
	body: RobotEventsFetchRequest
): Promise<Response> {
	if (body.authMethod !== 'room') {
		return json(request, { error: 'room_required' }, 409);
	}

	const room = namespace.get(namespace.idFromName(body.roomId));
	if (!(await room.isAuthenticated(body.authToken ?? ''))) {
		return json(request, { error: 'unauthorized' }, 401);
	}
	return fetchRobotEventsResources(request, env, body.roomId, await room.getRoomRobotEventsApiToken(), body);
}

async function fetchRobotEventsResources(
	request: Request,
	env: RobotEventsFetchEnv,
	roomId: string,
	roomApiToken: string,
	body: RobotEventsFetchRequest
): Promise<Response> {
	const roomToken = roomApiToken.trim();
	const selected = roomToken ? undefined : selectPrivateToken(roomId, privateTokenPool(env.PRIVATE_ROBOTEVENTS_TOKENS));
	const token = roomToken || selected || '';
	if (!token) {
		return json(request, { error: 'use_client_pool', useClientPool: true }, 409);
	}

	const client = Client({
		authorization: { token },
		request: {
			fetch: serverTokenFetch({
				roomId,
				roomLimiter: env.ROBOTEVENTS_ROOM_LIMITER,
				privateLimiter: selected ? env.ROBOTEVENTS_LIMITER : undefined
			})
		}
	});
	try {
		const payload = await downloadRobotEventsResources(client, body.eventId, body.divisionId, body.resources);
		return json(request, payload, 200);
	} catch (error) {
		if (error instanceof RobotEventsRateLimitError) {
			return json(request, { error: 'rate_limited' }, 429);
		}
		return json(request, { error: 'upstream_failed' }, 502);
	}
}

function json(request: Request, body: unknown, status: number): Response {
	return withFetchCors(request, Response.json(body, { status }));
}

function withFetchCors(request: Request, response: Response): Response {
	const origin = request.headers.get('Origin');
	if (!origin) {
		return response;
	}
	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', origin);
	headers.set('Access-Control-Allow-Methods', ROBOT_EVENTS_FETCH_CORS_METHODS);
	headers.set('Access-Control-Allow-Headers', 'Content-Type');
	headers.set('Vary', 'Origin');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
