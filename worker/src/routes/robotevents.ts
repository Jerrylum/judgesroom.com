import type { WRPCRootObject } from '@jerrylum/wrpc/server';
import { WRPCError } from '@jerrylum/wrpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
	ROBOT_EVENTS_CACHE_FETCH_MS,
	ROBOT_EVENTS_CACHE_FRESH_MS,
	robotEventsFetchRemainingMs,
	parseRobotEventsResourcePayload,
	ProvideRobotEventsCacheInputSchema,
	robotEventsCacheTopic,
	SubscribeRobotEventsCacheInputSchema,
	SubscribeRobotEventsCacheResultSchema,
	UnsubscribeRobotEventsCacheInputSchema,
	type ProvideRobotEventsCacheInput,
	type RobotEventsCachePayload,
	type RobotEventsCacheUpdate,
	type RobotEventsMatch,
	type RobotEventsRanking,
	type RobotEventsResource,
	type RobotEventsResourceStatus,
	type RobotEventsSkills,
	type RobotEventsTeam
} from '@judgesroom.com/protocol/src/robotevents-cache';
import { RobotEventsApiTokenSchema } from '@judgesroom.com/protocol/src/room-api';
import { assertAuthenticatedJudgeAdvisor } from '../access/tokens';
import { usesServerRobotEventsDownload, type RobotEventsDownloadJob, type RobotEventsServerFetchResult } from '../api/robotevents-fetch';
import { metadata, robotEventsCache, subscriptions as subscriptionRows } from '../db/schema';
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
): Promise<{ result: RobotEventsResourceStatus[]; updates: RobotEventsCacheUpdate[]; claimed: RobotEventsResource[] }> {
	return transaction(db, async (tx) => {
		const result: RobotEventsResourceStatus[] = [];
		const updates: RobotEventsCacheUpdate[] = [];
		const claimed: RobotEventsResource[] = [];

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
				claimed.push(resource);
				await tx
					.insert(robotEventsCache)
					.values({ resource, payload: null, fetchedAt: null, fetchingStarted: now })
					.onConflictDoUpdate({
						target: [robotEventsCache.resource],
						set: { fetchingStarted: now }
					});
				updates.push(
					stored
						? {
								state: 'FETCHING',
								resource,
								fetchingStarted: now,
								fetchingRemainingMs: ROBOT_EVENTS_CACHE_FETCH_MS,
								payload: stored.payload,
								fetchedAt: stored.fetchedAt
							}
						: { state: 'FETCHING', resource, fetchingStarted: now, fetchingRemainingMs: ROBOT_EVENTS_CACHE_FETCH_MS }
				);
			}

			const fetchingRemainingMs = robotEventsFetchRemainingMs(fetchingStarted, now);
			result.push(
				stored
					? {
							resource,
							state: 'HIT',
							payload: stored.payload,
							fetchedAt: stored.fetchedAt,
							fetchingStarted,
							...(fetchingStarted > 0 ? { fetchingRemainingMs } : {}),
							requireRefetch
						}
					: {
							resource,
							state: 'MISSED',
							fetchingStarted,
							...(fetchingStarted > 0 ? { fetchingRemainingMs } : {}),
							requireRefetch
						}
			);
		}

		return { result, updates, claimed };
	});
}

function payloadEntries(
	payload: Partial<RobotEventsCachePayload>
): Array<
	['teams', RobotEventsTeam[]] | ['rankings', RobotEventsRanking[]] | ['skills', RobotEventsSkills[]] | ['matches', RobotEventsMatch[]]
> {
	const entries: Array<
		['teams', RobotEventsTeam[]] | ['rankings', RobotEventsRanking[]] | ['skills', RobotEventsSkills[]] | ['matches', RobotEventsMatch[]]
	> = [];
	if (payload.teams) entries.push(['teams', payload.teams]);
	if (payload.rankings) entries.push(['rankings', payload.rankings]);
	if (payload.skills) entries.push(['skills', payload.skills]);
	if (payload.matches) entries.push(['matches', payload.matches]);
	return entries;
}

export async function provideRobotEventsCache(
	db: DatabaseOrTransaction,
	input: ProvideRobotEventsCacheInput,
	now = Date.now()
): Promise<RobotEventsCacheUpdate[]> {
	return transaction(db, async (tx) => {
		if (input.state === 'FETCH_FAILED') {
			for (const resource of input.resources) {
				await tx.update(robotEventsCache).set({ fetchingStarted: 0 }).where(eq(robotEventsCache.resource, resource));
			}
			return input.resources.map((resource) => ({ state: 'FETCH_FAILED' as const, resource }));
		}

		return writeRobotEventsCacheResult(tx, payloadEntries(input), now);
	});
}

async function writeRobotEventsCacheResult(
	tx: DatabaseOrTransaction,
	entries: Array<
		['teams', RobotEventsTeam[]] | ['rankings', RobotEventsRanking[]] | ['skills', RobotEventsSkills[]] | ['matches', RobotEventsMatch[]]
	>,
	now: number,
	leaseStarted?: number
): Promise<RobotEventsCacheUpdate[]> {
	const updates: RobotEventsCacheUpdate[] = [];

	for (const [resource, payload] of entries) {
		if (leaseStarted != null) {
			const row = await readResource(tx, resource);
			if (!row || row.fetchingStarted !== leaseStarted) continue;
		}

		const values = { payload, fetchedAt: now, fetchingStarted: 0 };
		const written = await tx
			.insert(robotEventsCache)
			.values({ resource, ...values })
			.onConflictDoUpdate({
				target: [robotEventsCache.resource],
				set: values,
				setWhere:
					leaseStarted == null
						? sql`${robotEventsCache.fetchedAt} is null or ${now} >= ${robotEventsCache.fetchedAt}`
						: sql`${robotEventsCache.fetchingStarted} = ${leaseStarted}`
			})
			.returning({ resource: robotEventsCache.resource });

		if (written.length === 0) continue;

		updates.push({ state: 'RESULT', resource, payload, fetchedAt: now });
	}

	return updates;
}

export async function acceptRobotEventsServerFetch(
	db: DatabaseOrTransaction,
	result: RobotEventsServerFetchResult,
	now = Date.now()
): Promise<RobotEventsCacheUpdate[]> {
	return transaction(db, async (tx) => {
		if (result.state === 'FETCH_FAILED') {
			const updates: RobotEventsCacheUpdate[] = [];
			for (const resource of result.resources) {
				const row = await readResource(tx, resource);
				if (!row || row.fetchingStarted !== result.fetchingStarted) continue;
				await tx.update(robotEventsCache).set({ fetchingStarted: 0 }).where(eq(robotEventsCache.resource, resource));
				updates.push({ state: 'FETCH_FAILED', resource });
			}
			return updates;
		}

		const parsed = ProvideRobotEventsCacheInputSchema.safeParse({ state: 'RESULT', ...result.payload });
		const entries = parsed.success && parsed.data.state === 'RESULT' ? payloadEntries(parsed.data) : [];
		if (entries.length === 0) {
			const updates: RobotEventsCacheUpdate[] = [];
			const rows = await tx.select().from(robotEventsCache);
			for (const row of rows) {
				if (row.fetchingStarted !== result.fetchingStarted) continue;
				await tx.update(robotEventsCache).set({ fetchingStarted: 0 }).where(eq(robotEventsCache.resource, row.resource));
				updates.push({ state: 'FETCH_FAILED', resource: row.resource });
			}
			return updates;
		}

		return writeRobotEventsCacheResult(tx, entries, now, result.fetchingStarted);
	});
}

async function roomUsesServerDownload(ctx: ServerContext): Promise<boolean> {
	return usesServerRobotEventsDownload(ctx.robotEvents, await readRobotEventsApiToken(ctx.db));
}

async function readRoomEventTarget(db: DatabaseOrTransaction): Promise<{ eventId: number; divisionId: number } | null> {
	const rows = await db.select({ eventId: metadata.robotEventsEventId, divisionId: metadata.divisionId }).from(metadata).limit(1);
	const eventId = rows[0]?.eventId;
	const divisionId = rows[0]?.divisionId;
	if (eventId == null || divisionId == null) return null;
	return { eventId, divisionId };
}

/** A room with access control accepts this only from the Judge Advisor. */
async function assertCanSetRobotEventsApiToken(ctx: ServerContext): Promise<void> {
	if (await ctx.network.isAccessControlEnabled()) {
		assertAuthenticatedJudgeAdvisor(ctx.auth);
	}
}

const RobotEventsApiTokenInputSchema = z.object({
	token: RobotEventsApiTokenSchema
});

export function broadcastRobotEventsCacheUpdate(db: DatabaseOrTransaction, source: ClientSource, update: RobotEventsCacheUpdate) {
	return broadcastTopic(db, robotEventsCacheTopic(update.resource), source, (client) => {
		client.onRobotEventsCache.notify(update);
	});
}

function broadcastUpdate(db: DatabaseOrTransaction, source: ClientSource, update: RobotEventsCacheUpdate) {
	return broadcastRobotEventsCacheUpdate(db, source, update);
}

export function buildRobotEventsRoute(w: WRPCRootObject<object, ServerContext, Record<string, never>>) {
	return {
		subscribeRobotEventsCache: w.procedure
			.input(SubscribeRobotEventsCacheInputSchema)
			.output(SubscribeRobotEventsCacheResultSchema)
			.mutation(async ({ ctx, input, session }) => {
				const serverDownload = await roomUsesServerDownload(ctx);
				const { result, updates, claimed } = await subscribeRobotEventsCache(
					ctx.db,
					session.currentClient.clientId,
					input.resources,
					input.refresh
				);
				for (const update of updates) await broadcastUpdate(ctx.db, session, update);

				if (serverDownload && claimed.length > 0) {
					const fetchingStarted = result.find((status) => claimed.includes(status.resource))?.fetchingStarted;
					const target = await readRoomEventTarget(ctx.db);
					let started = false;
					if (fetchingStarted != null && target && ctx.robotEvents.startDownload && session.roomId) {
						const job: RobotEventsDownloadJob = {
							roomId: session.roomId,
							fetchingStarted,
							resources: claimed,
							eventId: target.eventId,
							divisionId: target.divisionId
						};
						try {
							await ctx.robotEvents.startDownload(job);
							started = true;
						} catch (error) {
							console.error('Failed to start a VEX Events download', error);
						}
					}
					if (!started) {
						const failed = await provideRobotEventsCache(ctx.db, { state: 'FETCH_FAILED', resources: claimed });
						for (const update of failed) await broadcastUpdate(ctx.db, session, update);
					}

					return {
						resources: result.map((status) => {
							if (!claimed.includes(status.resource)) return status;
							if (started) return { ...status, requireRefetch: false };
							const { fetchingRemainingMs: _remaining, ...rest } = status;
							return { ...rest, requireRefetch: false, fetchingStarted: 0, fetchFailed: true };
						})
					};
				}

				const refetch = result.some((status) => status.requireRefetch) ? ({ method: 'client' } as const) : undefined;
				return { resources: result, ...(refetch ? { refetch } : {}) };
			}),

		unsubscribeRobotEventsCache: w.procedure.input(UnsubscribeRobotEventsCacheInputSchema).notify(async ({ ctx, input, session }) => {
			const topics = [...new Set(input.resources)].map(robotEventsCacheTopic);
			await ctx.db
				.delete(subscriptionRows)
				.where(and(eq(subscriptionRows.id, session.currentClient.clientId), inArray(subscriptionRows.topic, topics)));
		}),

		provideRobotEventsCache: w.procedure.input(ProvideRobotEventsCacheInputSchema).mutation(async ({ ctx, input, session }) => {
			if (await roomUsesServerDownload(ctx)) {
				throw new WRPCError('This room downloads VEX Events on the server');
			}
			const updates = await provideRobotEventsCache(ctx.db, input);
			for (const update of updates) await broadcastUpdate(ctx.db, session, update);
		}),

		getRobotEventsApiTokenStatus: w.procedure.output(z.object({ configured: z.boolean() })).query(async ({ ctx }) => {
			await assertCanSetRobotEventsApiToken(ctx);
			const token = await readRobotEventsApiToken(ctx.db);
			return { configured: token.length > 0 };
		}),

		setRobotEventsApiToken: w.procedure.input(RobotEventsApiTokenInputSchema).mutation(async ({ ctx, input }) => {
			await assertCanSetRobotEventsApiToken(ctx);
			const token = RobotEventsApiTokenSchema.parse(input.token);
			await writeRobotEventsApiToken(ctx.db, token);
		})
	};
}
