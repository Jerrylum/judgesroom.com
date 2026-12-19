import { ROBOTEVENTS_READ_SCOPE, ROBOTEVENTS_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import {
	RobotEventsApiTokenStatusSchema,
	SetRobotEventsApiTokenRequestSchema,
	type RobotEventsApiTokenApiError,
	type RobotEventsApiTokenStatus
} from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { readRobotEventsApiToken, writeRobotEventsApiToken } from '../secret-vault';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: RobotEventsApiTokenApiError['error']): Response {
	return Response.json({ error } satisfies RobotEventsApiTokenApiError, { status: 400 });
}

/** Look up the key, require robotevents:read, and report whether a room token is saved. The token is never returned. */
export async function readRobotEventsApiTokenStatus(
	db: DatabaseOrTransaction,
	keyIdHex: string
): Promise<RobotEventsApiTokenStatus | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(ROBOTEVENTS_READ_SCOPE)) {
		return null;
	}

	const token = await readRobotEventsApiToken(db);
	await markApiKeyUsed(db, key.id);
	return RobotEventsApiTokenStatusSchema.parse({ configured: token.length > 0 });
}

/** Save or clear this room's private VEX Events API Token. The token is never returned. */
export async function setRobotEventsApiTokenForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const key = await findApiKeyByKeyId(ctx.db, keyIdHex);
	if (!key || !key.scopes.includes(ROBOTEVENTS_WRITE_SCOPE)) {
		return unauthorized();
	}

	const parsed = SetRobotEventsApiTokenRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	await writeRobotEventsApiToken(ctx.db, parsed.data.token);
	await markApiKeyUsed(ctx.db, key.id);
	return Response.json(RobotEventsApiTokenStatusSchema.parse({ configured: parsed.data.token.length > 0 }));
}
