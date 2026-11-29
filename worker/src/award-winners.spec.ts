import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import type { AnyRouter, Session } from '@jerrylum/wrpc/server';
import { AwardWinnersResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys, awardNoWinners, finalAwardNominations, metadata } from './db/schema';
import { createTestServerContext, sampleTeamInfoAndData, seedTestDatabase } from './test-utils';
import type { ServerContext } from './server-router';
import { serverRouter } from './server-router';
import { hashApiKeyIdHex } from './api-token';
import { roomApi } from './api/app';
import { AWARD_WINNERS_READ_SCOPE, readAwardWinners } from './award-winners';
import { decodeApiToken, encodeApiToken } from './api-token';
import { parseRoomId } from './room-id';

const teamA = sampleTeamInfoAndData[0]!;
const teamB = sampleTeamInfoAndData[1]!;
const teamC = sampleTeamInfoAndData[2]!;

describe('award winners API', () => {
	let context: ServerContext & { cleanup: () => void };

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		await context.db.update(metadata).set({ divisionId: 1, judgingStep: 'winners_released' });
	});

	afterEach(() => {
		context.cleanup();
	});

	async function insertKey(keyIdHex: string, scopes: string[]) {
		const id = await hashApiKeyIdHex(keyIdHex);
		await context.db.insert(apiKeys).values({
			id: id ?? keyIdHex,
			name: 'Slides',
			scopes,
			createdAt: new Date('2026-11-29T00:00:00Z')
		});
	}

	it('returns judged winners once, caps other awards, and hides an award with no winner', async () => {
		await insertKey('ab'.repeat(16), [AWARD_WINNERS_READ_SCOPE]);
		await context.db.insert(finalAwardNominations).values([
			{ awardName: 'Design Award', ranking: 0, teamId: teamA.id, judgeGroupId: null },
			{ awardName: 'Design Award', ranking: 1, teamId: teamB.id, judgeGroupId: null },
			{ awardName: 'Teamwork Award', ranking: 0, teamId: teamA.id, judgeGroupId: null },
			{ awardName: 'Teamwork Award', ranking: 1, teamId: teamC.id, judgeGroupId: null },
			{ awardName: 'Excellence Award', ranking: 0, teamId: teamA.id, judgeGroupId: null },
			{ awardName: 'Volunteer Award', ranking: 0, teamId: teamB.id, judgeGroupId: null },
			{ awardName: 'Volunteer Award', ranking: 1, teamId: teamC.id, judgeGroupId: null }
		]);
		await context.db.insert(awardNoWinners).values({ awardName: 'Excellence Award' });

		const body = AwardWinnersResponseSchema.parse(await readAwardWinners(context.db, 'ab'.repeat(16)));
		expect(body).toMatchObject({
			eventName: 'Test Event',
			division: 1,
			judgingStep: 'winners_released'
		});

		const byName = new Map(body?.awards.map((award) => [award.name, award]));
		expect(byName.get('Excellence Award')).toMatchObject({ type: 'performance', winners: [] });
		expect(byName.get('Design Award')?.winners.map((team) => team.number)).toEqual(['123A', '456B']);
		expect(byName.get('Teamwork Award')?.winners.map((team) => team.number)).toEqual(['789C']);
		expect(byName.get('Volunteer Award')?.winners).toEqual([
			{
				number: '456B',
				name: 'Engineering Eagles',
				school: 'Central Middle School',
				city: 'Austin',
				grade: 'Middle School'
			}
		]);

		const [key] = await context.db.select().from(apiKeys);
		expect(key?.lastUsedAt).toBeInstanceOf(Date);
	});

	it('returns an empty award list until winners are released', async () => {
		await insertKey('ab'.repeat(16), [AWARD_WINNERS_READ_SCOPE]);
		await context.db.update(metadata).set({ judgingStep: 'award_deliberations' });
		await context.db
			.insert(finalAwardNominations)
			.values([{ awardName: 'Design Award', ranking: 0, teamId: teamA.id, judgeGroupId: null }]);

		const hidden = await readAwardWinners(context.db, 'ab'.repeat(16));
		expect(hidden).toMatchObject({ judgingStep: 'award_deliberations', awards: [] });

		const session = {
			broadcast: () => ({ onJudgingStepUpdate: { notify: () => {} } })
		} as unknown as Session<AnyRouter>;
		await expect(serverRouter.judging.releaseWinners._def._resolver!({ input: undefined, session, ctx: context })).resolves.toBeUndefined();
		const released = await readAwardWinners(context.db, 'ab'.repeat(16));
		expect(released?.judgingStep).toBe('winners_released');
		expect(released?.awards.find((award) => award.name === 'Design Award')?.winners.map((team) => team.number)).toEqual(['123A']);

		await serverRouter.judging.recallWinners._def._resolver!({ input: undefined, session, ctx: context });
		const recalled = await readAwardWinners(context.db, 'ab'.repeat(16));
		expect(recalled).toMatchObject({ judgingStep: 'award_deliberations', awards: [] });
	});

	it('rejects a revoked key and a key without award_winners:read', async () => {
		await insertKey('cd'.repeat(16), ['other:write']);
		expect(await readAwardWinners(context.db, 'cd'.repeat(16))).toBeNull();

		await insertKey('ef'.repeat(16), [AWARD_WINNERS_READ_SCOPE]);
		await context.db.delete(apiKeys);
		expect(await readAwardWinners(context.db, 'ef'.repeat(16))).toBeNull();
	});

	it('opens only the named room, and an edited object id does not open a room', async () => {
		const roomA = '11'.repeat(32);
		const roomB = '22'.repeat(32);
		const keyA = new Uint8Array(16).fill(1);
		const tokenA = encodeApiToken(keyA, roomA);
		const opened: string[] = [];

		const namespace = {
			idFromString(id: string) {
				if (id !== roomA && id !== roomB) {
					throw new Error('invalid durable object id');
				}
				return { name: undefined, hex: id };
			},
			get(id: { name?: string; hex: string }) {
				expect(id.name).toBeUndefined();
				opened.push(id.hex);
				return {
					getEventForApi: async () => new Response('Unauthorized', { status: 401 }),
					getTeamsForApi: async () => new Response('Unauthorized', { status: 401 }),
					getAwardWinnersForApi: async (keyIdHex: string) => {
						if (id.hex !== roomA || keyIdHex !== decodeApiToken(tokenA)?.keyIdHex) {
							return new Response('Unauthorized', { status: 401 });
						}
						return Response.json({ eventName: 'Room A', awards: [] });
					}
				};
			}
		};

		const ok = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/award-winners', {
				headers: { Authorization: `Bearer ${tokenA}` }
			}),
			undefined,
			{ WEBSOCKET_HIBERNATION_SERVER: namespace }
		);
		expect(ok.status).toBe(200);
		expect(await ok.json()).toMatchObject({ eventName: 'Room A' });
		expect(opened).toEqual([roomA]);

		const tokenForB = encodeApiToken(keyA, roomB);
		opened.length = 0;
		const wrongRoom = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/award-winners', {
				headers: { Authorization: `Bearer ${tokenForB}` }
			}),
			undefined,
			{ WEBSOCKET_HIBERNATION_SERVER: namespace }
		);
		expect(wrongRoom.status).toBe(401);
		expect(opened).toEqual([roomB]);

		const editedHex = `${roomA.slice(0, -1)}0`;
		const edited = encodeApiToken(keyA, editedHex);
		opened.length = 0;
		const rejected = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/award-winners', {
				headers: { Authorization: `Bearer ${edited}` }
			}),
			undefined,
			{ WEBSOCKET_HIBERNATION_SERVER: namespace }
		);
		expect(rejected.status).toBe(401);
		expect(opened).toEqual([]);
	});

	it('does not treat the durable object hex as a join room id', () => {
		expect(parseRoomId('ab'.repeat(32))).toBeNull();
		expect(parseRoomId('Ab3-_xY9QRstuvW012')).toBe('Ab3-_xY9QRstuvW012');
	});
});
