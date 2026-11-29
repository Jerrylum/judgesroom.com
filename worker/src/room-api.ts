import { decodeApiToken } from './api-token';

export type RoomApiObjectId = {
	readonly name?: string;
};

export interface RoomApiNamespace<TStub> {
	idFromString(id: string): RoomApiObjectId;
	get(id: RoomApiObjectId): TStub;
}

function withApiCors(request: Request, response: Response): Response {
	const origin = request.headers.get('Origin');
	if (!origin) {
		return response;
	}

	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', origin);
	headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
	headers.set('Access-Control-Allow-Headers', 'Authorization');
	headers.set('Vary', 'Origin');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function unauthorized(request: Request): Response {
	return withApiCors(request, new Response('Unauthorized', { status: 401 }));
}

/**
 * Bearer GET for one room API route. A bad token or an object id `idFromString` rejects
 * returns 401 without calling `get`.
 */
export async function handleRoomApiRequest<TStub>(
	request: Request,
	namespace: RoomApiNamespace<TStub>,
	invoke: (stub: NoInfer<TStub>, keyIdHex: string) => Promise<Response>
): Promise<Response> {
	if (request.method === 'OPTIONS') {
		return withApiCors(request, new Response(null, { status: 204 }));
	}
	if (request.method !== 'GET') {
		return withApiCors(request, new Response('Method not allowed', { status: 405 }));
	}

	const header = request.headers.get('Authorization');
	const bearer = header?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
	const decoded = bearer ? decodeApiToken(bearer) : null;
	if (!decoded) {
		return unauthorized(request);
	}

	let objectId: RoomApiObjectId;
	try {
		objectId = namespace.idFromString(decoded.durableObjectIdHex);
	} catch {
		return unauthorized(request);
	}

	const response = await invoke(namespace.get(objectId), decoded.keyIdHex);
	return withApiCors(request, response);
}
