import type { WRPCRootObject } from '@jerrylum/wrpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
	ROBOT_EVENTS_CACHE_FETCH_MS,
	ROBOT_EVENTS_CACHE_FRESH_MS,
	parseRobotEventsResourcePayload,
	ProvideRobotEventsCacheInputSchema,
	robotEventsCacheTopic,
	SubscribeRobotEventsCacheInputSchema,
	SubscribeRobotEventsCacheResultSchema,
	UnsubscribeRobotEventsCacheInputSchema,
	type RobotEventsRefetchInstruction,
	type ProvideRobotEventsCacheInput,
	type RobotEventsCacheUpdate,
	type RobotEventsMatch,
	type RobotEventsRanking,
	type RobotEventsResource,
	type RobotEventsResourceStatus,
	type RobotEventsSkills,
	type RobotEventsTeam
} from '@judgesroom.com/protocol/src/robotevents-cache';
import { assertAuthenticatedJudgeAdvisor } from '../access/tokens';
import { decideRobotEventsRefetch } from '../api/robotevents-fetch';
import { robotEventsCache, subscriptions as subscriptionRows } from '../db/schema';
import { readRobotEventsApiToken, writeRobotEventsApiToken } from '../secret-vault';
import type { ServerContext, DatabaseOrTransaction } from '../server-router';
import { transaction } from '../utils';
import { broadcastTopic, subscribeTopic, type ClientSource } from './subscriptions';

type CacheRow = typeof robotEventsCache.$inferSelect;

function storedResource(row: CacheRow | undefined, resource: RobotEventsResource): { payload: unknown; fetchedAt: number } | null {
	if (!row || row.fetchedAt == null || row.payload == null) return null;
	const parsed = parseRobotEventsResourcePayload(resource, row.payload);
	if (!parsed.success) return null;
	return { payload: parsed.data, fetchedAt: row.fetchedAt };
}

function fetchingStartedAt(row: CacheRow | undefined, now: number): number {
	if (!row || row.fetchingStarted === 0 || now - row.fetchingStarted >= ROBOT_EVENTS_CACHE_FETCH_MS) return 0;
	return row.fetchingStarted;
}

async function readResource(db: DatabaseOrTransaction, resource: RobotEventsResource): Promise<CacheRow | undefined> {
	const rows = await db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, resource));
	return rows[0];
}

export async function subscribeRobotEventsCache(
	db: DatabaseOrTransaction,
	clientId: string,
	resources: RobotEventsResource[],
	refresh: boolean,
	now = Date.now()
): Promise<{ result: RobotEventsResourceStatus[]; updates: RobotEventsCacheUpdate[] }> {
	return transaction(db, async (tx) => {
		const result: RobotEventsResourceStatus[] = [];
		const updates: RobotEventsCacheUpdate[] = [];

		for (const resource of resources) {
			const topic = robotEventsCacheTopic(resource);
			await subscribeTopic(tx, clientId, topic);

			const row = await readResource(tx, resource);
			const stored = storedResource(row, resource);
			const inProgress = fetchingStartedAt(row, now);
			const stale = stored == null || now - stored.fetchedAt >= ROBOT_EVENTS_CACHE_FRESH_MS;
			const requireRefetch = inProgress === 0 && (refresh || stale);
			let fetchingStarted = inProgress;

			if (requireRefetch) {
				fetchingStarted = now;
				await tx
					.insert(robotEventsCache)
					.values({ resource, payload: null, fetchedAt: null, fetchingStarted: now })
					.onConflictDoUpdate({
						target: [robotEventsCache.resource],
						set: { fetchingStarted: now }
					});
				updates.push(
					stored
						? { state: 'FETCHING', resource, fetchingStarted: now, payload: stored.payload, fetchedAt: stored.fetchedAt }
						: { state: 'FETCHING', resource, fetchingStarted: now }
				);
			}

			result.push(
				stored
					? { resource, state: 'HIT', payload: stored.payload, fetchedAt: stored.fetchedAt, fetchingStarted, requireRefetch }
					: { resource, state: 'MISSED', requireRefetch }
			);
		}

		return { result, updates };
	});
}

export async function provideRobotEventsCache(
	db: DatabaseOrTransaction,
	input: ProvideRobotEventsCacheInput
): Promise<RobotEventsCacheUpdate[]> {
	return transaction(db, async (tx) => {
		if (input.state === 'FETCH_FAILED') {
			for (const resource of input.resources) {
				await tx.update(robotEventsCache).set({ fetchingStarted: 0 }).where(eq(robotEventsCache.resource, resource));
			}
			return input.resources.map((resource) => ({ state: 'FETCH_FAILED' as const, resource }));
		}

		const updates: RobotEventsCacheUpdate[] = [];
		const entries: Array<
			['teams', RobotEventsTeam[]] | ['rankings', RobotEventsRanking[]] | ['skills', RobotEventsSkills[]] | ['matches', RobotEventsMatch[]]
		> = [];
		if (input.teams) entries.push(['teams', input.teams]);
		if (input.rankings) entries.push(['rankings', input.rankings]);
		if (input.skills) entries.push(['skills', input.skills]);
		if (input.matches) entries.push(['matches', input.matches]);

		for (const [resource, payload] of entries) {
			const values = { payload, fetchedAt: input.fetchedAt, fetchingStarted: 0 };
			const written = await tx
				.insert(robotEventsCache)
				.values({ resource, ...values })
				.onConflictDoUpdate({
					target: [robotEventsCache.resource],
					set: values,
					setWhere: sql`${robotEventsCache.fetchedAt} is null or ${input.fetchedAt} >= ${robotEventsCache.fetchedAt}`
				})
				.returning({ resource: robotEventsCache.resource });

			if (written.length === 0) continue;

			updates.push({ state: 'RESULT', resource, payload, fetchedAt: input.fetchedAt });
		}

		return updates;
	});
}

async function refetchInstruction(ctx: ServerContext, roomId: string): Promise<RobotEventsRefetchInstruction> {
	return decideRobotEventsRefetch(ctx.robotEvents, roomId, await readRobotEventsApiToken(ctx.db));
}

/** A room with access control accepts this only from the Judge Advisor. */
async function assertCanSetRobotEventsApiToken(ctx: ServerContext): Promise<void> {
	if (await ctx.network.isAccessControlEnabled()) {
		assertAuthenticatedJudgeAdvisor(ctx.auth);
	}
}

/** JWT compact form: base64url segments, `.` separators, and optional `=` padding. */
const RobotEventsApiTokenSchema = z
	.string()
	.trim()
	.max(2048)
	.regex(/^[A-Za-z0-9._=-]*$/);

const RobotEventsApiTokenInputSchema = z.object({
	token: RobotEventsApiTokenSchema
});

function broadcastUpdate(db: DatabaseOrTransaction, source: ClientSource, update: RobotEventsCacheUpdate) {
	return broadcastTopic(db, robotEventsCacheTopic(update.resource), source, (client) => {
		client.onRobotEventsCache.notify(update);
	});
}

export function buildRobotEventsRoute(w: WRPCRootObject<object, ServerContext, Record<string, never>>) {
	return {
		subscribeRobotEventsCache: w.procedure
			.input(SubscribeRobotEventsCacheInputSchema)
			.output(SubscribeRobotEventsCacheResultSchema)
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(Math.max(1, 3 * input.resources.length));
				const { result, updates } = await subscribeRobotEventsCache(ctx.db, session.currentClient.clientId, input.resources, input.refresh);
				for (const update of updates) await broadcastUpdate(ctx.db, session, update);
				const refetch = result.some((status) => status.requireRefetch) ? await refetchInstruction(ctx, session.roomId) : undefined;
				return { resources: result, ...(refetch ? { refetch } : {}) };
			}),

		unsubscribeRobotEventsCache: w.procedure.input(UnsubscribeRobotEventsCacheInputSchema).notify(async ({ ctx, input, session }) => {
			const topics = [...new Set(input.resources)].map(robotEventsCacheTopic);
			await ctx.db
				.delete(subscriptionRows)
				.where(and(eq(subscriptionRows.id, session.currentClient.clientId), inArray(subscriptionRows.topic, topics)));
		}),

		provideRobotEventsCache: w.procedure.input(ProvideRobotEventsCacheInputSchema).mutation(async ({ ctx, input, session }) => {
			const weight =
				input.state === 'FETCH_FAILED'
					? input.resources.length
					: Number(input.teams != null) + Number(input.rankings != null) + Number(input.skills != null) + Number(input.matches != null);
			await ctx.limits.consumeWriteBudget(Math.max(1, weight));
			const updates = await provideRobotEventsCache(ctx.db, input);
			for (const update of updates) await broadcastUpdate(ctx.db, session, update);
		}),

		getRobotEventsApiTokenStatus: w.procedure.output(z.object({ configured: z.boolean() })).query(async ({ ctx }) => {
			await assertCanSetRobotEventsApiToken(ctx);
			await ctx.limits.consumeReadBudget(1);
			const token = await readRobotEventsApiToken(ctx.db);
			return { configured: token.length > 0 };
		}),

		setRobotEventsApiToken: w.procedure.input(RobotEventsApiTokenInputSchema).mutation(async ({ ctx, input }) => {
			await assertCanSetRobotEventsApiToken(ctx);
			const token = RobotEventsApiTokenSchema.parse(input.token);
			await ctx.limits.consumeWriteBudget(1);
			await writeRobotEventsApiToken(ctx.db, token);
		})
	};
}
