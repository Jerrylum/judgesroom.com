import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import type { AnyRouter, Session } from '@jerrylum/wrpc/server';
import { generateRoomId } from '@judgesroom.com/protocol/src/room-id';
import type { RobotEventsCachePayload, RobotEventsCacheUpdate, RobotEventsResource } from '@judgesroom.com/protocol/src/robotevents-cache';
import { ROBOT_EVENTS_CACHE_FETCH_MS } from '@judgesroom.com/protocol/src/robotevents-cache';
import { openRoomApiTokenSealFromEnv } from '../room-api-token-seal';
import { readRobotEventsApiToken, writeRobotEventsApiToken } from '../secret-vault';
import { serverRouter, type ServerContext } from '../server-router';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import { robotEventsCache, metadata, subscriptions } from '../db/schema';
import { Authentication } from '../access/authentication';
import { getJudgeAdvisorAuthToken, resolveClientAuthentication } from '../access/tokens';

const SEAL_KEY = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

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
					fetchedAt: number;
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
		expect(missed).toEqual({
			resources: [{ resource: 'rankings', state: 'MISSED', requireRefetch: true }],
			refetch: { method: 'client' }
		});

		await provide('judge-a', { state: 'RESULT', fetchedAt: Date.now(), rankings: payload.rankings });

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
		expect(waiting).toEqual({ resources: [{ resource: 'rankings', state: 'MISSED', requireRefetch: false }] });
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

	it('broadcasts a rankings result and ignores an older copy', async () => {
		await subscribe('judge-a', ['rankings'], false);
		await subscribe('judge-b', ['rankings'], false);
		updates = [];

		await provide('judge-a', { state: 'RESULT', fetchedAt: 5_000, rankings: payload.rankings });
		expect(updates.map((entry) => entry.clientId).sort()).toEqual(['judge-a', 'judge-b']);

		updates = [];
		await provide('judge-a', { state: 'RESULT', fetchedAt: 1_000, rankings: payload.rankings });
		expect(updates).toEqual([]);

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0].fetchedAt).toBe(5_000);
	});

	it('stores a rankings result when no row exists yet', async () => {
		await provide('judge-a', { state: 'RESULT', fetchedAt: 5_000, rankings: payload.rankings });

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0]).toMatchObject({ fetchedAt: 5_000, fetchingStarted: 0, payload: payload.rankings });
	});

	it('fills a rankings lease that has no resource yet', async () => {
		await context.db.insert(robotEventsCache).values({
			resource: 'rankings',
			payload: null,
			fetchedAt: null,
			fetchingStarted: 1_000
		});

		await provide('judge-a', { state: 'RESULT', fetchedAt: 2_000, rankings: payload.rankings });

		const row = await context.db.select().from(robotEventsCache).where(eq(robotEventsCache.resource, 'rankings'));
		expect(row[0]).toMatchObject({ fetchedAt: 2_000, fetchingStarted: 0, payload: payload.rankings });
	});

	it('replaces a rankings resource fetched at the same time', async () => {
		const replacement = [{ teamNumber: '999A', divisionId: 1, rank: 1 }];
		await provide('judge-a', { state: 'RESULT', fetchedAt: 5_000, rankings: payload.rankings });
		await provide('judge-a', { state: 'RESULT', fetchedAt: 5_000, rankings: replacement });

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

	it('tells the browser to call the server with room auth when a private pool is set', async () => {
		context.robotEvents = { PRIVATE_ROBOTEVENTS_TOKENS: 'private-token' };
		const result = await subscribe('judge-a', ['rankings'], false);
		expect(result.refetch).toEqual({ method: 'server', authMethod: 'room' });
	});

	it('includes a seal for the room token when a seal key is set', async () => {
		const roomId = generateRoomId();
		await writeRobotEventsApiToken(context.db, 'room-token');
		context.robotEvents = { ROOM_API_TOKEN_SEAL_KEY: SEAL_KEY, PRIVATE_ROBOTEVENTS_TOKENS: 'private-token' };
		const result = await subscribe('judge-a', ['rankings'], false, roomId);
		expect(result.refetch?.method).toBe('server');
		if (result.refetch?.method !== 'server' || result.refetch.authMethod !== 'seal') {
			throw new Error('expected a seal');
		}
		await expect(openRoomApiTokenSealFromEnv(context.robotEvents, result.refetch.sealToken, Date.now())).resolves.toMatchObject({
			roomId,
			roomApiToken: 'room-token'
		});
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
