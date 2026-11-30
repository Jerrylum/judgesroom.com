import { WRPCError, type WRPCRootObject } from '@jerrylum/wrpc/server';
import { API_SCOPES, ApiScopeSchema, type ApiScope } from '@judgesroom.com/protocol/src/api-scope';
import { MAX_API_KEYS_PER_ROOM, TOO_MANY_API_KEYS } from '@judgesroom.com/protocol/src/api-key';
import { asc, count, eq } from 'drizzle-orm';
import z from 'zod';
import { assertAuthenticatedJudgeAdvisor } from '../access/tokens';
import { bytesToHex, encodeApiToken, generateApiKeyId, hashApiKeyIdHex } from '../api-token';
import { apiKeys } from '../db/schema';
import type { ServerContext } from '../server-router';

const ApiKeyNameSchema = z.string().trim().min(1).max(40);
/** SHA-256 of the key id. This is the revoke handle, not the secret. */
const ApiKeyIdSchema = z.string().regex(/^[0-9a-f]{64}$/);

const ApiKeySummarySchema = z.object({
	id: ApiKeyIdSchema,
	name: ApiKeyNameSchema,
	scopes: z.array(ApiScopeSchema),
	createdAt: z.number(),
	lastUsedAt: z.number().nullable()
});

async function assertCanManageApiKeys(ctx: ServerContext): Promise<void> {
	if (await ctx.network.isAccessControlEnabled()) {
		assertAuthenticatedJudgeAdvisor(ctx.auth);
	}
}

function toSummary(row: { id: string; name: string; scopes: string[]; createdAt: Date; lastUsedAt: Date | null }) {
	const scopes: ApiScope[] = [];
	for (const scope of row.scopes) {
		const parsed = ApiScopeSchema.safeParse(scope);
		if (parsed.success) {
			scopes.push(parsed.data);
		}
	}
	return {
		id: row.id,
		name: row.name,
		scopes,
		createdAt: row.createdAt.getTime(),
		lastUsedAt: row.lastUsedAt?.getTime() ?? null
	};
}

/** Insert one key. Throws TOO_MANY_API_KEYS when the room already has MAX_API_KEYS_PER_ROOM keys. */
export async function insertApiKey(
	ctx: ServerContext,
	input: { name: string; scopes: ApiScope[] }
): Promise<{ token: string; key: z.infer<typeof ApiKeySummarySchema> }> {
	const [existing] = await ctx.db.select({ value: count() }).from(apiKeys);
	if ((existing?.value ?? 0) >= MAX_API_KEYS_PER_ROOM) {
		throw new WRPCError(`A Judges' Room can have at most ${MAX_API_KEYS_PER_ROOM} API keys`, TOO_MANY_API_KEYS);
	}

	const scopes = API_SCOPES.filter((scope) => input.scopes.includes(scope));
	const keyId = generateApiKeyId();
	const keyIdHex = bytesToHex(keyId);
	const id = await hashApiKeyIdHex(keyIdHex);
	if (!id) {
		throw new WRPCError('Failed to create API key');
	}
	const [row] = await ctx.db.insert(apiKeys).values({ id, name: input.name, scopes, createdAt: new Date() }).returning();
	if (!row) {
		throw new WRPCError('Failed to create API key');
	}

	return {
		token: encodeApiToken(keyId, ctx.network.durableObjectIdHex),
		key: toSummary(row)
	};
}

export function buildApiKeysRoute(w: WRPCRootObject<object, ServerContext, Record<string, never>>) {
	return {
		listApiKeys: w.procedure.output(z.array(ApiKeySummarySchema)).query(async ({ ctx }) => {
			await assertCanManageApiKeys(ctx);
			await ctx.limits.consumeReadBudget(1);

			const rows = await ctx.db.select().from(apiKeys).orderBy(asc(apiKeys.createdAt));
			return rows.map(toSummary);
		}),

		createApiKey: w.procedure
			.input(z.object({ name: ApiKeyNameSchema, scopes: z.array(ApiScopeSchema).min(1) }))
			.output(z.object({ token: z.string(), key: ApiKeySummarySchema }))
			.mutation(async ({ ctx, input }) => {
				await assertCanManageApiKeys(ctx);
				await ctx.limits.consumeWriteBudget(1);
				return insertApiKey(ctx, input);
			}),

		revokeApiKey: w.procedure
			.input(z.object({ id: ApiKeyIdSchema }))
			.output(z.object({ ok: z.literal(true) }))
			.mutation(async ({ ctx, input }) => {
				await assertCanManageApiKeys(ctx);
				await ctx.limits.consumeWriteBudget(1);

				const deleted = await ctx.db.delete(apiKeys).where(eq(apiKeys.id, input.id)).returning({ id: apiKeys.id });
				if (deleted.length === 0) {
					throw new WRPCError('API key not found');
				}
				return { ok: true };
			})
	};
}
