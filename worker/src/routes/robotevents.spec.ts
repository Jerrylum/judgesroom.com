import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import type { AnyRouter, Session } from '@jerrylum/wrpc/server';
import type { RobotEventsCachePayload, RobotEventsCacheUpdate, RobotEventsResource } from '@judgesroom.com/protocol/src/robotevents-cache';
import { ROBOT_EVENTS_CACHE_FETCH_MS } from '@judgesroom.com/protocol/src/robotevents-cache';
import { readRobotEventsApiToken, writeRobotEventsApiToken } from '../secret-vault';
import { serverRouter, type ServerContext } from '../server-router';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import { robotEventsCache, metadata, subscriptions } from '../db/schema';
import { Authentication } from '../access/authentication';
import { getJudgeAdvisorAuthToken, resolveClientAuthentication } from '../access/tokens';
import { acceptRobotEventsServerFetch } from './robotevents';
import type { RobotEventsDownloadJob } from '../api/robotevents-fetch';

const payload: RobotEventsCachePayload = {
	teams: [{ number: '123A', grade: 'Middle School' }],
	rankings: [{ teamNumber: '123A', divisionId: 1, rank: 1 }],
	skills: [{ teamNumber: '123A', rank: 1, driverScore: 10, programmingScore: 20, overallScore: 30 }],
	matches: [
		{ id: 1, name: 'Q1', scheduled: '2026-11-27T09:00:00-05:00', field: '1', started: '', teamNumbers: [{ number: '123A', color: 'red' }] }
	]
};

describe('VEX Events cache', () => {
	let context: ServerContext & { cleanup: () => void };
	let updates: { clientId: string; update: RobotEventsCacheUpdate }[];

	function sessionFor(clientId: string, roomId = 'test-room'): Session<AnyRouter> {
		return {
			getClient: (targetId: string) =>
				({
					onRobotEventsCache: {
						notify: (update: RobotEventsCacheUpdate) => {
							updates.push({ clientId: targetId, update });
						}
					}
				}) as never,
			broadcast: () => {
				throw new Error('unused');
			},
			getServer: () => {
				throw new Error('unused');
			},
			roomId,
			currentClient: { clientId, deviceId: clientId, deviceName: clientId }
		};
	}

	async function subscribe(clientId: string, resources: RobotEventsResource[], refresh: boolean, roomId?: string) {
		return serverRouter.robotevents.subscribeRobotEventsCache._def._resolver!({
			input: { resources, refresh },
			session: sessionFor(clientId, roomId),
			ctx: context
		});
	}

	async function provide(
		clientId: string,
		input:
			| {
					state: 'RESULT';
					teams?: RobotEventsCachePayload['teams'];
					rankings?: RobotEventsCachePayload['rankings'];
					skills?: RobotEventsCachePayload['skills'];
			  }
			| { state: 'FETCH_FAILED'; resources: RobotEventsResource[] }
	) {
		return serverRouter.robotevents.provideRobotEventsCache._def._resolver!({
			input,
			session: sessionFor(clientId),
			ctx: context
		});
	}

	async function unsubscribe(clientId: string, resources: RobotEventsResource[]) {
		return serverRouter.robotevents.unsubscribeRobotEventsCache._def._resolver!({
			input: { resources },
			session: sessionFor(clientId),
			ctx: context
		});
	}

	async function enableServerDownload(startDownload?: (job: RobotEventsDownloadJob) => Promise<void>) {
		await context.db.update(metadata).set({ robotEventsEventId: 58288, divisionId: 1 });
		context.robotEvents = {
			PRIVATE_ROBOTEVENTS_TOKENS: 'private-token',
			startDownload: startDownload ?? (async () => {})
		};
	}

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		updates = [];
	});

	afterEach(() => {
		context.cleanup();
	});

	it('lets attendance fetch rankings, then shares that resource with excellence', async () => {
		const missed = await subscribe('judge-a', ['rankings'], false);
		expect(missed.resources[0]).toMatchObject({ resource: 'rankings', state: 'MISSED', requireRefetch: true });
		expect(missed.resources[0].fetchingStarted).toBeGreaterThan(0);
		expect(missed.refetch).toEqual({ method: 'client' });

		await provide('judge-a', { state: 'RESULT', rankings: payload.rankings });

		updates = [];
		const shared = await subscribe('judge-b', ['teams', 'rankings', 'skills'], false);
		expect(shared.resources.find((status) => status.resource === 'rankings')).toMatchObject({ state: 'HIT', requireRefetch: false });
		expect(shared.resources.find((status) => status.resource === 'teams')).toMatchObject({ state: 'MISSED', requireRefetch: true });
		expect(shared.resources.find((status) => status.resource === 'skills')).toMatchObject({ state: 'MISSED', requireRefetch: true });
		expect(shared.refetch).toEqual({ method: 'client' });
		expect(updates.map((entry) => entry.update)).toEqual([
			expect.objectContaining({ state: 'FETCHING', resource: 'teams' }),
			expect.objectContaining({ state: 'FETCHING', resource: 'skills' })
		]);
	});

	it('makes a second rankings subscriber wait for the download in progress', async () => {
		await subscribe('judge-a', ['rankings'], false);
		updates = [];

		const waiting = await subscribe('judge-b', ['rankings'], false);
		expect(waiting.resources[0]).toMatchObject({ resource: 'rankings', state: 'MISSED', requireRefetch: false });
		expect(waiting.resources[0].fetchingStarted).toBeGreaterThan(0);
		expect(waiting.resources[0].fetchingRemainingMs).toBeGreaterThan(0);
		expect(waiting.resources[0].fetchingRemainingMs).toBeLessThanOrEqual(ROBOT_EVENTS_CACHE_FETCH_MS);
		expect(waiting.refetch).toBeUndefined();
		expect(updates).toEqual([]);
	});

	it('keeps one rankings subscription when the same client subscribes twice', async () => {
		await subscribe('judge-a', ['rankings'], false);
		await subscribe('judge-a', ['rankings'], false);

		const rows = await context.db.select().from(subscriptions).where(eq(subscriptions.id, 'judge-a'));
		expect(rows.filter((row) => row.topic === 'robotEventsCache:rankings')).toHaveLength(1);
	});

	it('unsubscribes multiple resources in one call', async () => {
		await subscribe('judge-a', ['teams', 'rankings', 'skills'], false);
		await unsubscribe('judge-a', ['teams', 'skills']);

		const remaining = await context.db.select().from(subscriptions).where(eq(subscriptions.id, 'judge-a'));
		expect(remaining.map((row) => row.topic)).toEqual(['robotEventsCache:rankings']);
	});

	it('refetches a fresh rankings resource when refresh is requested', async () => {
		await context.db.insert(robotEventsCache).values({
			resource: 'rankings',
			payload: payload.rankings,
			fetchedAt: Date.now(),
			fetchingStarted: 0
		});

		const refreshed = await subscribe('judge-a', ['rankings'], true);
		expect(refreshed.resources[0]).toMatchObject({ resource: 'rankings', state: 'HIT', requireRefetch: true, payload: payload.rankings });
		expect(refreshed.refetch).toEqual({ method: 'client' });
		expect(updates).toEqual([
			{ clientId: 'judge-a', update: expect.objectContaining({ state: 'FETCHING', resource: 'rankings', payload: payload.rankings }) }
		]);

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].payload).toEqual(payload.rankings);
		expect(row[0].fetchingStarted).not.toBe(0);
	});

	it('does not start a second rankings download while one is in progress', async () => {
		await context.db.insert(robotEventsCache).values({
			resource: 'rankings',
			payload: payload.rankings,
			fetchedAt: Date.now(),
			fetchingStarted: Date.now()
		});

		const waiting = await subscribe('judge-a', ['rankings'], true);
		expect(waiting.resources[0]).toMatchObject({ requireRefetch: false, state: 'HIT' });
		expect(waiting.refetch).toBeUndefined();
		expect(updates).toEqual([]);
	});

	it('lets the next subscriber fetch a resource after the lease expires', async () => {
		await context.db.insert(robotEventsCache).values({
			resource: 'rankings',
			payload: null,
			fetchedAt: null,
			fetchingStarted: Date.now() - ROBOT_EVENTS_CACHE_FETCH_MS - 1_000
		});

		const again = await subscribe('judge-b', ['rankings'], false);
		expect(again.resources[0]).toMatchObject({ state: 'MISSED', requireRefetch: true });
		expect(again.refetch).toEqual({ method: 'client' });
	});

	it('broadcasts a rankings result stamped with the server clock', async () => {
		await subscribe('judge-a', ['rankings'], false);
		await subscribe('judge-b', ['rankings'], false);
		updates = [];

		const before = Date.now();
		await provide('judge-a', { state: 'RESULT', rankings: payload.rankings });
		const after = Date.now();
		expect(updates.map((entry) => entry.clientId).sort()).toEqual(['judge-a', 'judge-b']);
		expect(updates[0].update).toMatchObject({ state: 'RESULT', resource: 'rankings' });
		if (updates[0].update.state !== 'RESULT') throw new Error('expected a result');
		expect(updates[0].update.fetchedAt).toBeGreaterThanOrEqual(before);
		expect(updates[0].update.fetchedAt).toBeLessThanOrEqual(after);

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].fetchedAt).toBe(updates[0].update.fetchedAt);
	});

	it('stores a rankings result when no row exists yet', async () => {
		const before = Date.now();
		await provide('judge-a', { state: 'RESULT', rankings: payload.rankings });
		const after = Date.now();

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0]).toMatchObject({ fetchingStarted: 0, payload: payload.rankings });
		expect(row[0].fetchedAt).toBeGreaterThanOrEqual(before);
		expect(row[0].fetchedAt).toBeLessThanOrEqual(after);
	});

	it('fills a rankings lease that has no resource yet', async () => {
		await context.db.insert(robotEventsCache).values({
			resource: 'rankings',
			payload: null,
			fetchedAt: null,
			fetchingStarted: 1_000
		});

		await provide('judge-a', { state: 'RESULT', rankings: payload.rankings });

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0]).toMatchObject({ fetchingStarted: 0, payload: payload.rankings });
		expect(row[0].fetchedAt).toBeGreaterThan(0);
	});

	it('replaces a rankings resource with a later result', async () => {
		const replacement = [{ teamNumber: '999A', divisionId: 1, rank: 1 }];
		await provide('judge-a', { state: 'RESULT', rankings: payload.rankings });
		await provide('judge-a', { state: 'RESULT', rankings: replacement });

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].payload).toEqual(replacement);
	});

	it('clears only the failed resource lease', async () => {
		await subscribe('judge-a', ['rankings', 'skills'], false);
		updates = [];

		await provide('judge-a', { state: 'FETCH_FAILED', resources: ['rankings'] });
		expect(updates).toEqual([{ clientId: 'judge-a', update: { state: 'FETCH_FAILED', resource: 'rankings' } }]);

		const rankings = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		const skills = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'skills'));
		expect(rankings[0].fetchingStarted).toBe(0);
		expect(skills[0].fetchingStarted).not.toBe(0);
	});

	it('starts a server download and hides the client refetch when a private pool is set', async () => {
		const jobs: RobotEventsDownloadJob[] = [];
		await enableServerDownload(async (job) => {
			jobs.push(job);
		});

		const result = await subscribe('judge-a', ['rankings'], false);
		expect(result.refetch).toBeUndefined();
		expect(result.resources[0]).toMatchObject({ resource: 'rankings', state: 'MISSED', requireRefetch: false });
		expect(result.resources[0].fetchingStarted).toBeGreaterThan(0);
		expect(result.resources[0].fetchingRemainingMs).toBe(ROBOT_EVENTS_CACHE_FETCH_MS);
		expect(jobs).toEqual([
			{
				roomId: 'test-room',
				fetchingStarted: result.resources[0].fetchingStarted,
				resources: ['rankings'],
				eventId: 58288,
				divisionId: 1
			}
		]);
	});

	it('starts a server download when the room has its own token', async () => {
		const jobs: RobotEventsDownloadJob[] = [];
		await writeRobotEventsApiToken(context.db, 'room-token');
		await context.db.update(metadata).set({ robotEventsEventId: 58288, divisionId: 1 });
		context.robotEvents = {
			startDownload: async (job) => {
				jobs.push(job);
			}
		};

		const result = await subscribe('judge-a', ['rankings'], false);
		expect(result.refetch).toBeUndefined();
		expect(jobs).toHaveLength(1);
		expect(jobs[0].resources).toEqual(['rankings']);
	});

	it('rejects a client-provided cache when the room downloads on the server', async () => {
		await enableServerDownload();
		await expect(provide('judge-a', { state: 'RESULT', rankings: payload.rankings })).rejects.toThrow(/downloads VEX Events on the server/);
	});

	it('clears the lease when the server download cannot start', async () => {
		await enableServerDownload(async () => {
			throw new Error('download unavailable');
		});

		const result = await subscribe('judge-a', ['rankings'], false);
		expect(result.resources[0]).toMatchObject({ requireRefetch: false, fetchingStarted: 0, fetchFailed: true });
		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].fetchingStarted).toBe(0);
	});

	it('rejects a server result that fails the cache payload schema', async () => {
		await enableServerDownload();
		const claimed = await subscribe('judge-a', ['rankings'], false);
		const fetchingStarted = claimed.resources[0].fetchingStarted!;

		const written = await acceptRobotEventsServerFetch(context.db, {
			state: 'RESULT',
			fetchingStarted,
			payload: { rankings: [{ teamNumber: '12345678901', divisionId: 1, rank: 1 }] }
		});
		expect(written).toEqual([{ state: 'FETCH_FAILED', resource: 'rankings' }]);

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].payload).toBeNull();
		expect(row[0].fetchingStarted).toBe(0);
	});

	it('clears the lease when event metadata is missing', async () => {
		const jobs: RobotEventsDownloadJob[] = [];
		context.robotEvents = {
			PRIVATE_ROBOTEVENTS_TOKENS: 'private-token',
			startDownload: async (job) => {
				jobs.push(job);
			}
		};

		const result = await subscribe('judge-a', ['rankings'], false);
		expect(jobs).toEqual([]);
		expect(result.resources[0]).toMatchObject({ requireRefetch: false, fetchingStarted: 0, fetchFailed: true });
		expect(result.resources[0].fetchingRemainingMs).toBeUndefined();
		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].fetchingStarted).toBe(0);
	});

	it('clears the lease when the session has no room id', async () => {
		const jobs: RobotEventsDownloadJob[] = [];
		await enableServerDownload(async (job) => {
			jobs.push(job);
		});

		const result = await subscribe('judge-a', ['rankings'], false, '');
		expect(jobs).toEqual([]);
		expect(result.resources[0]).toMatchObject({ requireRefetch: false, fetchingStarted: 0, fetchFailed: true });
		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].fetchingStarted).toBe(0);
	});

	it('ignores a server FETCH_FAILED for a stale lease', async () => {
		await enableServerDownload();
		const claimed = await subscribe('judge-a', ['rankings'], false);
		const fetchingStarted = claimed.resources[0].fetchingStarted!;

		const written = await acceptRobotEventsServerFetch(context.db, {
			state: 'FETCH_FAILED',
			fetchingStarted: fetchingStarted - 1,
			resources: ['rankings']
		});
		expect(written).toEqual([]);

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].fetchingStarted).toBe(fetchingStarted);
	});

	it('writes only the resources present in a valid server result', async () => {
		await enableServerDownload();
		const claimed = await subscribe('judge-a', ['teams', 'rankings'], false);
		const fetchingStarted = claimed.resources[0].fetchingStarted!;

		const written = await acceptRobotEventsServerFetch(context.db, {
			state: 'RESULT',
			fetchingStarted,
			payload: { rankings: payload.rankings }
		});
		expect(written).toEqual([expect.objectContaining({ state: 'RESULT', resource: 'rankings', payload: payload.rankings })]);

		const rankings = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		const teams = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'teams'));
		expect(rankings[0].payload).toEqual(payload.rankings);
		expect(rankings[0].fetchingStarted).toBe(0);
		expect(teams[0].payload).toBeNull();
		expect(teams[0].fetchingStarted).toBe(fetchingStarted);
	});

	it('rejects a client-pool provide after a room token is saved mid-download', async () => {
		await subscribe('judge-a', ['rankings'], false);
		await writeRobotEventsApiToken(context.db, 'room-token');
		await expect(provide('judge-a', { state: 'RESULT', rankings: payload.rankings })).rejects.toThrow(/downloads VEX Events on the server/);
	});

	it('writes a server result only for the active lease', async () => {
		await enableServerDownload();
		const claimed = await subscribe('judge-a', ['rankings'], false);
		const fetchingStarted = claimed.resources[0].fetchingStarted!;
		updates = [];

		await acceptRobotEventsServerFetch(context.db, {
			state: 'RESULT',
			fetchingStarted: fetchingStarted - 1,
			payload: { rankings: payload.rankings }
		});
		let row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].payload).toBeNull();
		expect(row[0].fetchingStarted).toBe(fetchingStarted);

		const before = Date.now();
		const written = await acceptRobotEventsServerFetch(context.db, {
			state: 'RESULT',
			fetchingStarted,
			payload: { rankings: payload.rankings }
		});
		const after = Date.now();
		expect(written).toEqual([expect.objectContaining({ state: 'RESULT', resource: 'rankings', payload: payload.rankings })]);
		row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].payload).toEqual(payload.rankings);
		expect(row[0].fetchingStarted).toBe(0);
		expect(row[0].fetchedAt).toBeGreaterThanOrEqual(before);
		expect(row[0].fetchedAt).toBeLessThanOrEqual(after);
	});

	it('saves a room VEX Events API Token and reports that one is configured', async () => {
		expect(await readRobotEventsApiToken(context.db)).toBe('');
		await serverRouter.robotevents.setRobotEventsApiToken._def._resolver!({
			input: { token: '  room-token  ' },
			session: sessionFor('judge-a'),
			ctx: context
		});
		expect(await readRobotEventsApiToken(context.db)).toBe('room-token');
		await expect(
			serverRouter.robotevents.getRobotEventsApiTokenStatus._def._resolver!({
				input: undefined,
				session: sessionFor('judge-a'),
				ctx: context
			})
		).resolves.toEqual({ configured: true });

		await serverRouter.robotevents.setRobotEventsApiToken._def._resolver!({
			input: { token: '' },
			session: sessionFor('judge-a'),
			ctx: context
		});
		expect(await readRobotEventsApiToken(context.db)).toBe('');
	});

	it('rejects a token that is not JWT characters', async () => {
		await expect(
			serverRouter.robotevents.setRobotEventsApiToken._def._resolver!({
				input: { token: 'room token' },
				session: sessionFor('judge-a'),
				ctx: context
			})
		).rejects.toThrow();
		await expect(
			serverRouter.robotevents.setRobotEventsApiToken._def._resolver!({
				input: { token: '令牌' },
				session: sessionFor('judge-a'),
				ctx: context
			})
		).rejects.toThrow();
		expect(await readRobotEventsApiToken(context.db)).toBe('');

		await serverRouter.robotevents.setRobotEventsApiToken._def._resolver!({
			input: { token: 'eyJhbGciOi.eyJzdWI.abc-_=' },
			session: sessionFor('judge-a'),
			ctx: context
		});
		expect(await readRobotEventsApiToken(context.db)).toBe('eyJhbGciOi.eyJzdWI.abc-_=');
	});

	it('lets a Judge Advisor save the token when access control is on, and rejects a judge', async () => {
		await context.db.update(metadata).set({ accessControlEnabled: true });
		await expect(
			serverRouter.robotevents.setRobotEventsApiToken._def._resolver!({
				input: { token: 'room-token' },
				session: sessionFor('judge-a'),
				ctx: context
			})
		).rejects.toThrow(/Judge Advisor/);

		const token = await getJudgeAdvisorAuthToken(context.db);
		const authentication = await resolveClientAuthentication(context.db, token ?? '');
		const jaContext = { ...context, auth: Authentication.withFixture(authentication!) };
		await serverRouter.robotevents.setRobotEventsApiToken._def._resolver!({
			input: { token: 'room-token' },
			session: sessionFor('judge-a'),
			ctx: jaContext
		});
		expect(await readRobotEventsApiToken(context.db)).toBe('room-token');
		await expect(
			serverRouter.robotevents.getRobotEventsApiTokenStatus._def._resolver!({
				input: undefined,
				session: sessionFor('judge-a'),
				ctx: jaContext
			})
		).resolves.toEqual({ configured: true });
	});
});
