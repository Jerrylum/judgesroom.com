import { eq } from 'drizzle-orm';
import { ACCESS_READ_SCOPE, ACCESS_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { RoomIdSchema } from '@judgesroom.com/protocol/src/room-id';
import {
	AccessResponseSchema,
	PatchAccessRequestSchema,
	RotateAccessRequestSchema,
	type AccessApiError,
	type AccessResponse
} from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { generateAuthToken, getJudgeAdvisorAuthToken, upsertJudgeAdvisorAuthToken } from '../access/tokens';
import { judges, metadata } from '../db/schema';
import { broadcastDeviceListUpdate } from '../routes/device';
import { getRoomState } from '../routes/essential';
import { notificationClientSource } from '../routes/subscriptions';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: AccessApiError['error']): Response {
	return Response.json({ error } satisfies AccessApiError, { status: 400 });
}

async function requireScope(db: DatabaseOrTransaction, keyIdHex: string, scope: typeof ACCESS_READ_SCOPE | typeof ACCESS_WRITE_SCOPE) {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(scope)) {
		return null;
	}
	return key;
}

async function loadAccessResponse(ctx: ServerContext, publicRoomId: string | null): Promise<AccessResponse | null> {
	const roomId = RoomIdSchema.safeParse(publicRoomId);
	if (!roomId.success) {
		return null;
	}

	const [room] = await ctx.db.select({ accessControlEnabled: metadata.accessControlEnabled }).from(metadata).limit(1);
	if (!room) {
		return null;
	}

	const judgeAdvisorAuthToken = await getJudgeAdvisorAuthToken(ctx.db);
	if (room.accessControlEnabled && !judgeAdvisorAuthToken) {
		return null;
	}

	const judgeRows = await ctx.db.select({ id: judges.id, name: judges.name, authToken: judges.authToken }).from(judges);
	const tokensVisible = room.accessControlEnabled;

	return AccessResponseSchema.parse({
		roomId: roomId.data,
		accessControlEnabled: room.accessControlEnabled,
		judgeAdvisor: { authToken: tokensVisible ? judgeAdvisorAuthToken : null },
		judges: judgeRows.map((row) => ({
			id: row.id,
			name: row.name,
			authToken: tokensVisible ? row.authToken : null
		}))
	});
}

async function broadcastAccessChange(ctx: ServerContext): Promise<void> {
	await broadcastDeviceListUpdate(ctx, notificationClientSource(ctx.network));
	const message = await getRoomState(ctx.db);
	ctx.network.broadcastNotification({ kind: 'notification', path: 'onEventSetupUpdate', input: message });
}

async function accessResponseAfterWrite(ctx: ServerContext, keyId: string, roomId: string | null): Promise<Response> {
	await markApiKeyUsed(ctx.db, keyId);
	const body = await loadAccessResponse(ctx, roomId);
	if (!body) {
		return unauthorized();
	}
	return Response.json(body);
}

/** Look up the key, require access:read, and return room id plus join-link tokens when access control is on. */
export async function readAccess(ctx: ServerContext, keyIdHex: string, roomId: string | null): Promise<AccessResponse | null> {
	const key = await requireScope(ctx.db, keyIdHex, ACCESS_READ_SCOPE);
	if (!key) {
		return null;
	}

	const body = await loadAccessResponse(ctx, roomId);
	if (!body) {
		return null;
	}

	await markApiKeyUsed(ctx.db, key.id);
	return body;
}

/**
 * Turn access control on or off. Enabling matches Event Settings: mint a new Judge Advisor token,
 * then disconnect every client because the API has no current browser session to keep.
 */
export async function patchAccessForApi(ctx: ServerContext, keyIdHex: string, body: unknown, roomId: string | null): Promise<Response> {
	const key = await requireScope(ctx.db, keyIdHex, ACCESS_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}

	const parsed = PatchAccessRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	const [room] = await ctx.db.select({ accessControlEnabled: metadata.accessControlEnabled }).from(metadata).limit(1);
	if (!room) {
		return unauthorized();
	}

	if (room.accessControlEnabled !== parsed.data.accessControlEnabled) {
		if (parsed.data.accessControlEnabled) {
			await upsertJudgeAdvisorAuthToken(ctx.db, generateAuthToken());
		}

		// SAFETY: Must kick every client when AC toggles.
		// With AC on, authorizeConnect only accepts controlled attachments, and DO
		// single-concurrency means no reconnect can slip in before the flag is written
		// below. Mutations then trust that uncontrolled sockets cannot exist while AC
		// is on (no per-mutation requireAuthenticated). Do not remove or narrow this kick.
		await ctx.network.kickAllClients();
		await ctx.db.update(metadata).set({ accessControlEnabled: parsed.data.accessControlEnabled, updatedAt: new Date() });
		await ctx.directory.sync();
		await broadcastAccessChange(ctx);
	}

	return accessResponseAfterWrite(ctx, key.id, roomId);
}

/** Rotate the Judge Advisor token or one judge token, then disconnect devices that used the previous token. */
export async function rotateAccessForApi(ctx: ServerContext, keyIdHex: string, body: unknown, roomId: string | null): Promise<Response> {
	const key = await requireScope(ctx.db, keyIdHex, ACCESS_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}

	const parsed = RotateAccessRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	if (!(await ctx.network.isAccessControlEnabled())) {
		return invalid('access_control_disabled');
	}

	if ('target' in parsed.data) {
		await upsertJudgeAdvisorAuthToken(ctx.db, generateAuthToken());
		await ctx.network.kickJudgeAdvisors();
	} else {
		const authToken = generateAuthToken();
		const updated = await ctx.db.update(judges).set({ authToken }).where(eq(judges.id, parsed.data.judgeId)).returning();
		if (updated.length === 0) {
			return invalid('unknown_judge');
		}
		await ctx.network.kickJudge(parsed.data.judgeId);
	}

	await broadcastAccessChange(ctx);
	return accessResponseAfterWrite(ctx, key.id, roomId);
}
