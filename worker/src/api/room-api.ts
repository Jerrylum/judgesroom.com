import { decodeApiToken } from '../api-token';
import { parseRoomId } from '../room-id';

export type RoomApiObjectId = {
	readonly name?: string;
};

export interface RoomApiNamespace<TStub> {
	idFromString(id: string): RoomApiObjectId;
	idFromName(name: string): RoomApiObjectId;
	get(id: RoomApiObjectId): TStub;
}

export const READ_CORS_METHODS = 'GET, OPTIONS';
export const JUDGE_CORS_METHODS = 'GET, POST, PUT, DELETE, OPTIONS';
export const JUDGE_GROUP_CORS_METHODS = 'GET, POST, DELETE, OPTIONS';
export const JUDGE_GROUP_ASSIGNMENT_CORS_METHODS = 'POST, OPTIONS';

export function withApiCors(request: Request, response: Response, methods: string): Response {
	const origin = request.headers.get('Origin');
	if (!origin) {
		return response;
	}

	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', origin);
	headers.set('Access-Control-Allow-Methods', methods);
	headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
	headers.set('Vary', 'Origin');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function unauthorized(request: Request, methods: string): Response {
	return withApiCors(request, new Response('Unauthorized', { status: 401 }), methods);
}

/** OPTIONS succeeds. Every other method is rejected without opening a room. */
export function rejectRoomApiMethod(request: Request, methods: string): Response {
	if (request.method === 'OPTIONS') {
		return withApiCors(request, new Response(null, { status: 204 }), methods);
	}
	return withApiCors(request, new Response('Method not allowed', { status: 405 }), methods);
}

/**
 * Bearer call for one room API route. A bad token or an object id `idFromString` rejects
 * returns 401 without calling `get`.
 */
export async function handleRoomApiRequest<TStub>(
	request: Request,
	namespace: RoomApiNamespace<TStub>,
	invoke: (stub: NoInfer<TStub>, keyIdHex: string) => Promise<Response>,
	options?: { method?: string; corsMethods?: string }
): Promise<Response> {
	const method = options?.method ?? 'GET';
	const corsMethods = options?.corsMethods ?? READ_CORS_METHODS;
	if (request.method === 'OPTIONS') {
		return withApiCors(request, new Response(null, { status: 204 }), corsMethods);
	}
	if (request.method !== method) {
		return withApiCors(request, new Response('Method not allowed', { status: 405 }), corsMethods);
	}

	const header = request.headers.get('Authorization');
	const bearer = header?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
	const decoded = bearer ? decodeApiToken(bearer) : null;
	if (!decoded) {
		return unauthorized(request, corsMethods);
	}

	let objectId: RoomApiObjectId;
	try {
		objectId = namespace.idFromString(decoded.durableObjectIdHex);
	} catch {
		return unauthorized(request, corsMethods);
	}

	const response = await invoke(namespace.get(objectId), decoded.keyIdHex);
	return withApiCors(request, response, corsMethods);
}

export const ISSUE_API_KEY_CORS_METHODS = 'POST, OPTIONS';

function issueApiKeyInvalid(request: Request): Response {
	return withApiCors(request, Response.json({ error: 'invalid_request' }, { status: 400 }), ISSUE_API_KEY_CORS_METHODS);
}

/**
 * POST /api/v1/rooms/{roomId}/api-keys. The room id comes from the path.
 * The body is the value Hono already accepted. A room id that fails the schema does not open a Durable Object.
 */
export async function handleIssueApiKeyRequest<
	TStub extends { handleApiRequest(call: { operation: 'createApiKeyFromJoin'; body: unknown }): Promise<Response> }
>(request: Request, namespace: RoomApiNamespace<TStub>, roomIdParam: string, body: unknown): Promise<Response> {
	if (request.method === 'OPTIONS') {
		return withApiCors(request, new Response(null, { status: 204 }), ISSUE_API_KEY_CORS_METHODS);
	}
	if (request.method !== 'POST') {
		return withApiCors(request, new Response('Method not allowed', { status: 405 }), ISSUE_API_KEY_CORS_METHODS);
	}

	const roomId = parseRoomId(roomIdParam);
	if (!roomId) {
		return issueApiKeyInvalid(request);
	}

	let objectId: RoomApiObjectId;
	try {
		objectId = namespace.idFromName(roomId);
	} catch {
		return withApiCors(request, new Response('Unauthorized', { status: 401 }), ISSUE_API_KEY_CORS_METHODS);
	}

	const response = await namespace.get(objectId).handleApiRequest({ operation: 'createApiKeyFromJoin', body });
	return withApiCors(request, response, ISSUE_API_KEY_CORS_METHODS);
}
