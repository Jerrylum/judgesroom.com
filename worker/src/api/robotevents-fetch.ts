import { downloadRobotEventsResources } from '@judgesroom.com/robotevents/src/download';
import type { RobotEventsCachePayload, RobotEventsResource } from '@judgesroom.com/protocol/src/robotevents-cache';
import { Client } from 'events.vex';

/** One count per upstream page that uses any token in the private pool. */
const ROBOTEVENTS_LIMIT_KEY = 'robotevents';

export class RobotEventsRateLimitError extends Error {
	constructor() {
		super('ROBOTEVENTS_RATE_LIMITED');
		this.name = 'RobotEventsRateLimitError';
	}
}

/** Matches the Cloudflare rate-limit binding without depending on Worker globals. */
export type RobotEventsRateLimiter = {
	limit(options: { key: string }): Promise<{ success: boolean }>;
};

export type RobotEventsFetchEnv = {
	/** Comma-separated private VEX Events API Tokens. A room without BYOT uses one of them. Blank tells the client to fetch itself. */
	PRIVATE_ROBOTEVENTS_TOKENS?: string;
	/** 300 per minute for the whole pool, one count per upstream page. */
	ROBOTEVENTS_LIMITER: RobotEventsRateLimiter;
	/** 50 per minute for one room, one count per upstream page. Applies with BYOT and without it. */
	ROBOTEVENTS_ROOM_LIMITER: RobotEventsRateLimiter;
};

export type RobotEventsRefetchEnv = {
	PRIVATE_ROBOTEVENTS_TOKENS?: string;
	startDownload?: (job: RobotEventsDownloadJob) => Promise<void>;
};

export type RobotEventsDownloadJob = {
	roomId: string;
	fetchingStarted: number;
	resources: RobotEventsResource[];
	eventId: number;
	divisionId: number;
};

export type RobotEventsServerFetchResult =
	| {
			state: 'RESULT';
			fetchingStarted: number;
			payload: Partial<RobotEventsCachePayload>;
	  }
	| {
			state: 'FETCH_FAILED';
			fetchingStarted: number;
			resources: RobotEventsResource[];
	  };

/**
 * Counts key usage for one upstream page, then performs the request.
 * A page counts against the room. A page that uses the pool counts again on one shared limit, 300 per minute.
 */
export function serverTokenFetch(options: {
	roomId: string;
	roomLimiter: RobotEventsRateLimiter;
	privateLimiter?: RobotEventsRateLimiter;
}): typeof fetch {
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

/** The same room id always selects the same token. */
export function selectPrivateToken(roomId: string, pool: readonly string[]): string | undefined {
	if (pool.length === 0) return undefined;
	let hash = 0;
	for (let i = 0; i < roomId.length; i++) {
		hash = Math.imul(hash, 31) + roomId.charCodeAt(i);
	}
	return pool[(hash >>> 0) % pool.length];
}

/** A room token or the private pool lets the Worker download. Otherwise the browser uses its public pool. */
export function usesServerRobotEventsDownload(env: { PRIVATE_ROBOTEVENTS_TOKENS?: string }, roomApiToken: string): boolean {
	return roomApiToken.trim().length > 0 || privateTokenPool(env.PRIVATE_ROBOTEVENTS_TOKENS).length > 0;
}

export interface RobotEventsFetchStub {
	getRoomRobotEventsApiToken(): Promise<string>;
	acceptRobotEventsServerFetch(result: RobotEventsServerFetchResult): Promise<void>;
}

export async function downloadRobotEventsForRoom(
	env: RobotEventsFetchEnv,
	roomId: string,
	roomApiToken: string,
	eventId: number,
	divisionId: number,
	resources: readonly RobotEventsResource[]
): Promise<Partial<RobotEventsCachePayload>> {
	const roomToken = roomApiToken.trim();
	const selected = roomToken ? undefined : selectPrivateToken(roomId, privateTokenPool(env.PRIVATE_ROBOTEVENTS_TOKENS));
	const token = roomToken || selected || '';
	if (!token) {
		throw new Error('No VEX Events API Token is available for this room');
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
	return downloadRobotEventsResources(client, eventId, divisionId, resources);
}
