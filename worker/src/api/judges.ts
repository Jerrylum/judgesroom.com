import { WRPCError } from '@jerrylum/wrpc/server';
import { JUDGES_READ_SCOPE, JUDGES_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { JudgeSchema, RemoveJudgeInputSchema, TOO_MANY_JUDGES, type Judge } from '@judgesroom.com/protocol/src/judging';
import type { JudgeApiError } from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { TOO_MANY_REQUESTS } from '../rate-limit';
import { broadcastDeviceListUpdate } from '../routes/device';
import { assertJudgeCanBeSaved, assertJudgeRosterSize, getJudges, removeJudge, replaceJudges, upsertJudge } from '../routes/judge';
import { notificationClientSource } from '../routes/subscriptions';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: JudgeApiError['error']): Response {
	return Response.json({ error } satisfies JudgeApiError, { status: 400 });
}

function isForeignKeyError(error: unknown): boolean {
	return error instanceof Error && /FOREIGN KEY constraint failed/i.test(error.message);
}

async function requireScope(db: DatabaseOrTransaction, keyIdHex: string, scope: typeof JUDGES_READ_SCOPE | typeof JUDGES_WRITE_SCOPE) {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(scope)) {
		return null;
	}
	return key;
}

async function charge(ctx: ServerContext, weight: number): Promise<Response | null> {
	try {
		await ctx.limits.consumeWriteBudget(weight);
		return null;
	} catch (error) {
		if (error instanceof WRPCError && error.code === TOO_MANY_REQUESTS) {
			return new Response('Too Many Requests', { status: 429 });
		}
		throw error;
	}
}

async function broadcastJudges(ctx: ServerContext): Promise<Judge[]> {
	const judges = await getJudges(ctx.db);
	ctx.network.broadcastNotification({ kind: 'notification', path: 'onAllJudgesUpdate', input: judges });
	return judges;
}

async function disconnectJudges(ctx: ServerContext, judgeIds: string[]): Promise<void> {
	if (judgeIds.length === 0) {
		return;
	}
	await Promise.all(judgeIds.map((judgeId) => ctx.network.kickJudge(judgeId)));
	await broadcastDeviceListUpdate(ctx, notificationClientSource(ctx.network));
}

/** Look up the key, require judges:read, and return the roster without access tokens. */
export async function readJudges(db: DatabaseOrTransaction, keyIdHex: string): Promise<{ judges: Judge[] } | null> {
	const key = await requireScope(db, keyIdHex, JUDGES_READ_SCOPE);
	if (!key) {
		return null;
	}
	const judges = await getJudges(db);
	await markApiKeyUsed(db, key.id);
	return { judges };
}

/** Upsert one judge. Matches judge.updateJudge: a new id counts toward the roster limit, and an existing token is kept. */
export async function updateJudgeForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const limited = await charge(ctx, 2);
	if (limited) {
		return limited;
	}

	const key = await requireScope(ctx.db, keyIdHex, JUDGES_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}
	const parsed = JudgeSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	try {
		await assertJudgeCanBeSaved(ctx.db, parsed.data);
	} catch (error) {
		if (error instanceof WRPCError && error.code === TOO_MANY_JUDGES) {
			return invalid('too_many_judges');
		}
		throw error;
	}

	try {
		await upsertJudge(ctx.db, parsed.data);
	} catch (error) {
		if (isForeignKeyError(error)) {
			return invalid('unknown_judge_group');
		}
		throw error;
	}

	await markApiKeyUsed(ctx.db, key.id);
	await broadcastJudges(ctx);
	return Response.json(parsed.data);
}

/** Remove one judge and disconnect that judge's devices. Matches judge.removeJudge. */
export async function removeJudgeForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const limited = await charge(ctx, 4);
	if (limited) {
		return limited;
	}

	const key = await requireScope(ctx.db, keyIdHex, JUDGES_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}
	const parsed = RemoveJudgeInputSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	await removeJudge(ctx.db, parsed.data.judgeId);
	await markApiKeyUsed(ctx.db, key.id);
	await broadcastJudges(ctx);
	await disconnectJudges(ctx, [parsed.data.judgeId]);
	return new Response(null, { status: 204 });
}

/** Replace the roster. Judges missing from the list are removed and disconnected. Matches judge.updateAllJudges. */
export async function replaceJudgesForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const limited = await charge(ctx, 1);
	if (limited) {
		return limited;
	}

	const key = await requireScope(ctx.db, keyIdHex, JUDGES_WRITE_SCOPE);
	if (!key) {
		return unauthorized();
	}
	const parsed = JudgeSchema.array().safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	if (parsed.data.length > 0) {
		const limitedItems = await charge(ctx, parsed.data.length * 2);
		if (limitedItems) {
			return limitedItems;
		}
	}

	try {
		assertJudgeRosterSize(parsed.data.length);
	} catch (error) {
		if (error instanceof WRPCError && error.code === TOO_MANY_JUDGES) {
			return invalid('too_many_judges');
		}
		throw error;
	}

	let removed: string[];
	try {
		removed = await replaceJudges(ctx.db, parsed.data);
	} catch (error) {
		if (isForeignKeyError(error)) {
			return invalid('unknown_judge_group');
		}
		throw error;
	}

	await markApiKeyUsed(ctx.db, key.id);
	const judges = await broadcastJudges(ctx);
	await disconnectJudges(ctx, removed);
	return Response.json({ judges });
}
