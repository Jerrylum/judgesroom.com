import { RobotEventsFetchRequestSchema, type RobotEventsFetchRequest } from '@judgesroom.com/protocol/src/robotevents-fetch';
import { openRoomApiTokenSealFromEnv } from '../room-api-token-seal';
import type { RoomApiNamespace } from './room-api';

export interface RobotEventsFetchStub {
	isAuthenticated(auth: string): Promise<boolean>;
	getRoomRobotEventsApiToken(): Promise<string>;
}

export const ROBOT_EVENTS_FETCH_CORS_METHODS = 'POST, OPTIONS';

/**
 * POST /api/v1/robotevents/fetch.
 * A seal key accepts only authMethod `seal` and does not call the room. No seal key accepts only authMethod `room`.
 * `resources` names the lists to fetch. Either path stops here: the upstream VEX Events request is not implemented.
 * `parsedBody` is set when OpenAPI already read the request body.
 */
export async function handleRobotEventsFetch(
	request: Request,
	env: { ROOM_API_TOKEN_SEAL_KEY?: string },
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
		return handleSealAuthenticatedFetch(request, sealKey, parsed.data);
	}
	return handleRoomAuthenticatedFetch(request, namespace, parsed.data);
}

async function handleSealAuthenticatedFetch(request: Request, sealKey: string, body: RobotEventsFetchRequest): Promise<Response> {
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
	// Held for the upstream fetch, which is not implemented.
	void seal.roomApiToken;
	return notImplemented(request);
}

async function handleRoomAuthenticatedFetch(
	request: Request,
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
	const roomRobotEventsApiToken = await room.getRoomRobotEventsApiToken();
	// Held for the upstream fetch, which is not implemented.
	void roomRobotEventsApiToken;
	return notImplemented(request);
}

function notImplemented(request: Request): Response {
	return json(request, { error: 'not_implemented' }, 501);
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
