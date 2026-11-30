import { WRPCError } from '@jerrylum/wrpc/server';
import { TOO_MANY_API_KEYS } from '@judgesroom.com/protocol/src/api-key';
import { IssueApiKeyRequestSchema, type IssueApiKeyError } from '@judgesroom.com/protocol/src/room-api';
import { resolveClientAuthentication } from '../access/tokens';
import { TOO_MANY_REQUESTS } from '../rate-limit';
import { insertApiKey } from '../routes/api-keys';
import type { ServerContext } from '../server-router';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: IssueApiKeyError['error']): Response {
	return Response.json({ error } satisfies IssueApiKeyError, { status: 400 });
}

/**
 * Create one API key for the room named by the join link.
 * A body that fails the schema is free. An accepted body uses 2 writes before auth and the key limit.
 * When access control is on, `auth` must be the Judge Advisor token.
 */
export async function createApiKeyFromJoin(ctx: ServerContext, body: unknown): Promise<Response> {
	const parsed = IssueApiKeyRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	try {
		await ctx.limits.consumeWriteBudget(2);
	} catch (error) {
		if (error instanceof WRPCError && error.code === TOO_MANY_REQUESTS) {
			return new Response('Too Many Requests', { status: 429 });
		}
		throw error;
	}

	if (await ctx.network.isAccessControlEnabled()) {
		const auth = parsed.data.auth === undefined ? null : await resolveClientAuthentication(ctx.db, parsed.data.auth);
		if (!auth || auth.role !== 'judge_advisor') {
			return unauthorized();
		}
	}

	try {
		const created = await insertApiKey(ctx, { name: parsed.data.name, scopes: parsed.data.scopes });
		return Response.json(created);
	} catch (error) {
		if (error instanceof WRPCError && error.code === TOO_MANY_API_KEYS) {
			return invalid('too_many_api_keys');
		}
		throw error;
	}
}
