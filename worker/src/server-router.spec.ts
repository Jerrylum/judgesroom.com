import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { MAX_JUDGE_GROUPS_PER_ROOM } from '@judgesroom.com/protocol/src/judging';
import { serverRouter } from './server-router';
import { judgeGroups } from './db/schema';
import { createTestServerContext, seedTestDatabase, sampleTeamInfoAndData } from './test-utils';
import { getAwards, getTeamInfos, getEssentialData } from './routes/essential';
import { createJudgesRoomRecord } from './routes/handshake';
import { getTeamData } from './routes/team';
import { getJudges } from './routes/judge';
import type { ServerContext } from './server-router';
import type { AnyRouter, Session } from '@jerrylum/wrpc/server';

describe('ServerRouter', () => {
	let context: ServerContext & { cleanup: () => void };
	let session: Session<AnyRouter>;

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);

		// Minimal session with broadcast handlers used by routes
		session = {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			getClient: () => ({}) as any,
			broadcast: () =>
				({
					onDeviceListUpdate: { notify: () => {} },
					onEventSetupUpdate: { notify: () => {} },
					onAllTeamDataUpdate: { notify: () => {} },
					onTeamDataUpdate: { notify: () => {} },
					onAllJudgesUpdate: { notify: () => {} },
					onReassignTeams: { notify: () => {} }
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
				}) as any,
			getServer: () => {
				throw new Error('getServer() cannot be called from server-side session');
			},
			roomId: 'test-room',
			currentClient: {
				clientId: 'test-client',
				deviceId: 'test-device',
				deviceName: 'Test Device'
			}
		};
	});

	afterEach(async () => {
		// Allow any pending async operations to complete before cleanup
		// This prevents database connection errors in broadcast operations
		await new Promise((resolve) => setTimeout(resolve, 10));
		context.cleanup();
	});

	describe('essential helpers', () => {
		it('getAwards: all and by type', async () => {
			const all = await getAwards(context.db);
			expect(all).toHaveLength(4);
			const perf = await getAwards(context.db, 'performance');
			expect(perf).toHaveLength(1);
		});

		it('getTeamInfos: all and by group', async () => {
			const all = await getTeamInfos(context.db);
			expect(all).toHaveLength(4);
			const groupA = await getTeamInfos(context.db, 'Group A');
			expect(groupA).toHaveLength(2);
		});

		it('getEssentialData returns full dataset', async () => {
			const data = await getEssentialData(context.db);
			expect(data.eventName).toBe('Test Event');
			expect(data.judgeGuideVersion).toBe('1.0');
			expect(data.awards.length).toBeGreaterThan(0);
			expect(data.teamInfos.length).toBeGreaterThan(0);
			expect(data.judgeGroups.length).toBeGreaterThan(0);
		});
	});

	describe('handshake router', () => {
		it('joinJudgesRoom returns starter kit', async () => {
			const resolver = serverRouter.handshake.joinJudgesRoom._def._resolver!;
			const result = await resolver({ input: undefined, session, ctx: context });
			expect(result.essentialData.eventName).toBe('Test Event');
			expect(Array.isArray(result.teamData)).toBe(true);
			expect(Array.isArray(result.judges)).toBe(true);
		});

		it('createJudgesRoom rejects when metadata present', async () => {
			await expect(
				createJudgesRoomRecord(context.db, {
					essentialData: await getEssentialData(context.db),
					teamData: [],
					judges: []
				})
			).rejects.toThrow(/already exists/);
		});

		it('destroyJudgesRoom returns success', async () => {
			const resolver = serverRouter.handshake.destroyJudgesRoom._def._resolver!;
			const result = await resolver({ input: undefined, session, ctx: context });
			expect(result.success).toBe(true);
		});
	});

	describe('essential.updateEssentialData', () => {
		it('updates metadata and collections', async () => {
			const current = await getEssentialData(context.db);
			const input = {
				...current,
				eventName: 'Updated Event Name',
				awards: current.awards.slice(0, 2),
				teamInfos: current.teamInfos.slice(0, 2),
				judgeGroups: current.judgeGroups.slice(0, 1)
			};
			const resolver = serverRouter.essential.updateEssentialData._def._resolver!;
			await resolver({ input, session, ctx: context });
			const updated = await getEssentialData(context.db);
			expect(updated.eventName).toBe('Updated Event Name');
			expect(updated.awards).toHaveLength(2);
			expect(updated.teamInfos).toHaveLength(2);
			expect(updated.judgeGroups).toHaveLength(1);
		});

		it('updates metadata and collections with empty arrays', async () => {
			const current = await getEssentialData(context.db);
			const input = {
				...current,
				eventName: 'Updated Event Name',
				awards: []
			};
			const resolver = serverRouter.essential.updateEssentialData._def._resolver!;
			await resolver({ input, session, ctx: context });
			const updated = await getEssentialData(context.db);
			expect(updated.eventName).toBe('Updated Event Name');
			expect(updated.awards).toHaveLength(0);
			expect(updated.teamInfos).toHaveLength(4);
			expect(updated.judgeGroups).toHaveLength(1);
		});

		it('moves submission caches when a team changes judge group', async () => {
			const { judgeGroups, judgeGroupsAssignedTeams, judgeGroupsSubmissionsCache, judges, engineeringNotebookRubrics } = await import(
				'./db/schema'
			);
			const groupA = 'group-1';
			const groupB = 'group-2';
			const judgeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
			const movedTeamId = sampleTeamInfoAndData[0].id;
			const stayingTeamId = sampleTeamInfoAndData[1].id;
			const movedEnrId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
			const stayingEnrId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

			await context.db.insert(judgeGroups).values({ id: groupB, name: 'Group 2' });
			await context.db.insert(judges).values({
				id: judgeId,
				name: 'Judge',
				groupId: groupA,
				authToken: 'test-token-essential-cache'
			});
			await context.db.insert(judgeGroupsAssignedTeams).values({ order: 0, judgeGroupId: groupA, teamId: movedTeamId });
			await context.db.insert(engineeringNotebookRubrics).values([
				{ id: movedEnrId, teamId: movedTeamId, judgeId, rubric: {}, notes: '', timestamp: Date.now() },
				{ id: stayingEnrId, teamId: stayingTeamId, judgeId, rubric: {}, notes: '', timestamp: Date.now() }
			]);
			await context.db.insert(judgeGroupsSubmissionsCache).values([
				{
					judgeGroupId: groupA,
					teamId: movedTeamId,
					judgeId,
					timestamp: Date.now(),
					enrId: movedEnrId,
					tiId: null,
					tnId: null,
					score: 10
				},
				{
					judgeGroupId: groupA,
					teamId: stayingTeamId,
					judgeId,
					timestamp: Date.now(),
					enrId: stayingEnrId,
					tiId: null,
					tnId: null,
					score: 8
				}
			]);

			const current = await getEssentialData(context.db);
			await serverRouter.essential.updateEssentialData._def._resolver!({
				input: {
					...current,
					judgeGroups: [
						{ id: groupA, name: 'Group 1', assignedTeams: [] },
						{ id: groupB, name: 'Group 2', assignedTeams: [movedTeamId] }
					]
				},
				session,
				ctx: context
			});

			const caches = await context.db.select().from(judgeGroupsSubmissionsCache);
			expect(caches.find((cache) => cache.teamId === movedTeamId)?.judgeGroupId).toBe(groupB);
			expect(caches.find((cache) => cache.teamId === stayingTeamId)?.judgeGroupId).toBe(groupA);
		});
	});

	describe('team router', () => {
		it('getTeamData and updateTeamData', async () => {
			const getResolver = serverRouter.team.getTeamData._def._resolver!;
			const updateResolver = serverRouter.team.updateTeamData._def._resolver!;
			const before = await getResolver({ input: undefined, session, ctx: context });
			expect(before).toHaveLength(4);
			const team = before[0];
			await updateResolver({ input: { ...team, absent: true }, session, ctx: context });
			const after = await getTeamData(context.db);
			expect(after.find((t) => t.id === team.id)?.absent).toBe(true);
		});

		it('applies digital link rules and keeps the stored status', async () => {
			const updateResolver = serverRouter.team.updateTeamData._def._resolver!;
			const teams = await getTeamData(context.db);
			const team = teams.find((row) => row.notebookLink !== '') ?? teams[0];
			await updateResolver({
				input: { ...team, notebookLink: '', notebookDevelopmentStatus: 'undetermined' },
				session,
				ctx: context
			});
			expect((await getTeamData(context.db)).find((row) => row.id === team.id)?.notebookDevelopmentStatus).toBe('not_submitted');

			await updateResolver({
				input: { ...team, notebookLink: 'https://notes.example', notebookDevelopmentStatus: 'not_submitted' },
				session,
				ctx: context
			});
			const reviewed = (await getTeamData(context.db)).find((row) => row.id === team.id);
			expect(reviewed?.notebookDevelopmentStatus).toBe('undetermined');

			await updateResolver({
				input: { ...reviewed!, notebookDevelopmentStatus: 'developing' },
				session,
				ctx: context
			});
			await updateResolver({
				input: { ...reviewed!, notebookLink: '', notebookDevelopmentStatus: 'not_submitted' },
				session,
				ctx: context
			});
			const scored = (await getTeamData(context.db)).find((row) => row.id === team.id);
			expect(scored?.notebookLink).toBe('');
			expect(scored?.notebookDevelopmentStatus).toBe('developing');
		});
	});

	describe('notebook submission method change', () => {
		it('turns notebook link broken into not reviewed when switching to physical', async () => {
			const updateTeam = serverRouter.team.updateTeamData._def._resolver!;
			const updateEssential = serverRouter.essential.updateEssentialData._def._resolver!;
			const [team] = await getTeamData(context.db);
			await updateTeam({
				input: { ...team, notebookDevelopmentStatus: 'notebook_link_broken' },
				session,
				ctx: context
			});
			const current = await getEssentialData(context.db);
			await updateEssential({
				input: { ...current, notebookSubmissionMethod: 'physical' },
				session,
				ctx: context
			});
			expect((await getTeamData(context.db)).find((row) => row.id === team.id)?.notebookDevelopmentStatus).toBe('undetermined');
			expect((await getEssentialData(context.db)).notebookSubmissionMethod).toBe('physical');
		});
	});

	describe('judge router', () => {
		it('get, upsert, remove judge via updateAllJudges', async () => {
			const getResolver = serverRouter.judge.getJudges._def._resolver!;
			const updateResolver = serverRouter.judge.updateJudge._def._resolver!;
			const updateAllResolver = serverRouter.judge.updateAllJudges._def._resolver!;
			const initial = await getResolver({ input: undefined, session, ctx: context });
			const newJudge = { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'New Judge', groupId: 'group-1' };
			await updateResolver({ input: newJudge, session, ctx: context });
			const withNew = await getJudges(context.db);
			expect(withNew.some((j) => j.id === newJudge.id)).toBe(true);
			await updateAllResolver({ input: initial, session, ctx: context });
			const afterRemove = await getJudges(context.db);
			expect(afterRemove.length).toBe(initial.length);
			expect(afterRemove.some((j) => j.id === newJudge.id)).toBe(false);
		});

		it('removeJudge', async () => {
			const judgeId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

			await serverRouter.judge.updateJudge._def._resolver!({
				input: { id: judgeId, name: 'Removable Judge', groupId: 'group-1' },
				session,
				ctx: context
			});

			await serverRouter.judge.removeJudge._def._resolver!({
				input: { judgeId },
				session,
				ctx: context
			});
			const after = await getJudges(context.db);
			expect(after.some((j) => j.id === judgeId)).toBe(false);
		});
	});

	describe('judgeGroup', () => {
		it('moves a team and its submission caches to another judge group', async () => {
			const { judgeGroups, judgeGroupsAssignedTeams, judgeGroupsSubmissionsCache, judges, engineeringNotebookRubrics } = await import(
				'./db/schema'
			);
			const groupA = '11111111-1111-4111-8111-111111111111';
			const groupB = '22222222-2222-4222-8222-222222222222';
			const judgeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
			const teamId = sampleTeamInfoAndData[0].id;
			const enrId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

			await context.db.insert(judgeGroups).values([
				{ id: groupA, name: 'Alpha' },
				{ id: groupB, name: 'Beta' }
			]);
			await context.db.insert(judges).values({
				id: judgeId,
				name: 'Judge',
				groupId: groupA,
				authToken: 'test-token-reassign-cache'
			});
			await context.db.insert(judgeGroupsAssignedTeams).values({
				order: 0,
				judgeGroupId: groupA,
				teamId
			});
			await context.db.insert(engineeringNotebookRubrics).values({
				id: enrId,
				teamId,
				judgeId,
				rubric: {},
				notes: '',
				timestamp: Date.now()
			});
			await context.db.insert(judgeGroupsSubmissionsCache).values({
				judgeGroupId: groupA,
				teamId,
				judgeId,
				timestamp: Date.now(),
				enrId,
				tiId: null,
				tnId: null,
				score: 10
			});

			await serverRouter.judgeGroup.reassignTeam._def._resolver!({
				input: { teamId, toJudgeGroupId: groupB },
				session,
				ctx: context
			});

			const essential = await getEssentialData(context.db);
			const alpha = essential.judgeGroups.find((g) => g.id === groupA);
			const beta = essential.judgeGroups.find((g) => g.id === groupB);
			expect(alpha?.assignedTeams).not.toContain(teamId);
			expect(beta?.assignedTeams).toContain(teamId);

			const caches = await context.db.select().from(judgeGroupsSubmissionsCache).where(eq(judgeGroupsSubmissionsCache.teamId, teamId));
			expect(caches).toHaveLength(1);
			expect(caches[0]?.judgeGroupId).toBe(groupB);
		});

		it('deals every listed team in one save, including an absent team', async () => {
			const { judgeGroups, judgeGroupsAssignedTeams, judgeGroupsSubmissionsCache, judges, engineeringNotebookRubrics, teams } =
				await import('./db/schema');
			const groupA = '11111111-1111-4111-8111-111111111111';
			const groupB = '22222222-2222-4222-8222-222222222222';
			const judgeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
			const presentId = sampleTeamInfoAndData[0].id;
			const unassignedId = sampleTeamInfoAndData[1].id;
			const absentId = sampleTeamInfoAndData[2].id;
			const enrId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

			await context.db.insert(judgeGroups).values([
				{ id: groupA, name: 'Alpha' },
				{ id: groupB, name: 'Beta' }
			]);
			await context.db.insert(judges).values({
				id: judgeId,
				name: 'Judge',
				groupId: groupA,
				authToken: 'test-token-random-assign'
			});
			await context.db.update(teams).set({ absent: true }).where(eq(teams.id, absentId));
			await context.db.insert(judgeGroupsAssignedTeams).values([
				{ order: 0, judgeGroupId: groupA, teamId: presentId },
				{ order: 1, judgeGroupId: groupA, teamId: absentId }
			]);
			await context.db.insert(engineeringNotebookRubrics).values({
				id: enrId,
				teamId: presentId,
				judgeId,
				rubric: {},
				notes: '',
				timestamp: Date.now()
			});
			await context.db.insert(judgeGroupsSubmissionsCache).values({
				judgeGroupId: groupA,
				teamId: presentId,
				judgeId,
				timestamp: Date.now(),
				enrId,
				tiId: null,
				tnId: null,
				score: 10
			});

			await serverRouter.judgeGroup.randomlyAssignTeams._def._resolver!({
				input: {
					assignments: [
						{ teamId: presentId, toJudgeGroupId: groupB },
						{ teamId: unassignedId, toJudgeGroupId: groupB },
						{ teamId: absentId, toJudgeGroupId: groupB }
					]
				},
				session,
				ctx: context
			});

			const essential = await getEssentialData(context.db);
			const alpha = essential.judgeGroups.find((group) => group.id === groupA);
			const beta = essential.judgeGroups.find((group) => group.id === groupB);
			expect(alpha?.assignedTeams).toEqual([]);
			expect(beta?.assignedTeams).toEqual(expect.arrayContaining([presentId, unassignedId, absentId]));

			const caches = await context.db.select().from(judgeGroupsSubmissionsCache).where(eq(judgeGroupsSubmissionsCache.teamId, presentId));
			expect(caches).toHaveLength(1);
			expect(caches[0]?.judgeGroupId).toBe(groupB);
		});

		it('leaves assignments unchanged when the write budget is rejected', async () => {
			const { judgeGroups, judgeGroupsAssignedTeams } = await import('./db/schema');
			const groupA = '11111111-1111-4111-8111-111111111111';
			const groupB = '22222222-2222-4222-8222-222222222222';
			const teamId = sampleTeamInfoAndData[0].id;

			await context.db.insert(judgeGroups).values([
				{ id: groupA, name: 'Alpha' },
				{ id: groupB, name: 'Beta' }
			]);
			await context.db.insert(judgeGroupsAssignedTeams).values({ order: 0, judgeGroupId: groupA, teamId });
			context.limits.consumeWriteBudget = async () => {
				throw new Error('budget');
			};

			await expect(
				serverRouter.judgeGroup.randomlyAssignTeams._def._resolver!({
					input: { assignments: [{ teamId, toJudgeGroupId: groupB }] },
					session,
					ctx: context
				})
			).rejects.toThrow('budget');

			const essential = await getEssentialData(context.db);
			expect(essential.judgeGroups.find((group) => group.id === groupA)?.assignedTeams).toContain(teamId);
			expect(essential.judgeGroups.find((group) => group.id === groupB)?.assignedTeams).not.toContain(teamId);
		});

		it('renames a judge group without moving its teams', async () => {
			await serverRouter.judgeGroup.updateJudgeGroup._def._resolver!({
				input: { id: 'group-1', name: 'Design' },
				session,
				ctx: context
			});

			const essential = await getEssentialData(context.db);
			expect(essential.judgeGroups.find((group) => group.id === 'group-1')?.name).toBe('Design');
		});

		it('creates an empty judge group', async () => {
			await serverRouter.judgeGroup.createJudgeGroup._def._resolver!({
				input: { id: '33333333-3333-4333-8333-333333333333', name: 'Design' },
				session,
				ctx: context
			});

			const essential = await getEssentialData(context.db);
			const created = essential.judgeGroups.find((group) => group.id === '33333333-3333-4333-8333-333333333333');
			expect(created?.name).toBe('Design');
			expect(created?.assignedTeams).toEqual([]);
		});

		it('removes a judge group and leaves its teams unassigned', async () => {
			const { judgeGroupsAssignedTeams, judges } = await import('./db/schema');
			const groupB = '22222222-2222-4222-8222-222222222222';
			const judgeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
			const teamId = sampleTeamInfoAndData[0].id;

			await context.db.insert(judgeGroups).values({ id: groupB, name: 'Beta' });
			await context.db.insert(judges).values({
				id: judgeId,
				name: 'Judge',
				groupId: groupB,
				authToken: 'test-token-remove-group'
			});
			await context.db.insert(judgeGroupsAssignedTeams).values({ order: 0, judgeGroupId: groupB, teamId });

			await serverRouter.judgeGroup.removeJudgeGroup._def._resolver!({
				input: { judgeGroupId: groupB },
				session,
				ctx: context
			});

			const essential = await getEssentialData(context.db);
			expect(essential.judgeGroups.some((group) => group.id === groupB)).toBe(false);
			expect(essential.judgeGroups.find((group) => group.id === 'group-1')?.assignedTeams).not.toContain(teamId);
			const remainingJudges = await getJudges(context.db);
			expect(remainingJudges.some((judge) => judge.id === judgeId)).toBe(false);

			await expect(
				serverRouter.judgeGroup.removeJudgeGroup._def._resolver!({
					input: { judgeGroupId: 'group-1' },
					session,
					ctx: context
				})
			).rejects.toThrow(/at least one judge group/);

			const after = await getEssentialData(context.db);
			expect(after.judgeGroups.some((group) => group.id === 'group-1')).toBe(true);
		});

		it('rejects a judge group past the room cap', async () => {
			const existing = await context.db.select({ id: judgeGroups.id }).from(judgeGroups);
			for (let index = existing.length; index < MAX_JUDGE_GROUPS_PER_ROOM; index++) {
				await context.db.insert(judgeGroups).values({ id: `group-extra-${index}`, name: `Extra ${index}` });
			}

			await expect(
				serverRouter.judgeGroup.createJudgeGroup._def._resolver!({
					input: { id: '44444444-4444-4444-8444-444444444444', name: 'Overflow' },
					session,
					ctx: context
				})
			).rejects.toThrow(/at most 20/);
		});
	});

	// describe('client router', () => {
	// 	it('getClients and kickClient (offline)', async () => {
	// 		// Ensure there is at least one offline client by joining Judges' Room
	// 		await serverRouter.handshake.joinJudgesRoom._def._resolver!({ input: undefined, session, ctx: context });
	// 		const getResolver = serverRouter.client.getClients._def._resolver!;
	// 		const clients = await getResolver({ input: undefined, session, ctx: context });
	// 		expect(clients.length).toBeGreaterThan(0);
	// 		const kickResolver = serverRouter.client.kickClient._def._resolver!;
	// 		const result = await kickResolver({ input: { clientId: clients[0].clientId }, session, ctx: context });
	// 		expect(result.success).toBe(false);
	// 	});
	// });
	describe('device router', () => {
		it('getDevices and kickDevice (offline)', async () => {
			// Ensure there is at least one offline device by joining Judges' Room
			await serverRouter.handshake.joinJudgesRoom._def._resolver!({ input: undefined, session, ctx: context });
			const getResolver = serverRouter.device.getDevices._def._resolver!;
			const devices = await getResolver({ input: undefined, session, ctx: context });
			expect(devices.length).toBeGreaterThan(0);
		});

		it('leaveJudgesRoom removes the current device from the device list', async () => {
			await serverRouter.handshake.joinJudgesRoom._def._resolver!({ input: undefined, session, ctx: context });
			const before = await serverRouter.device.getDevices._def._resolver!({ input: undefined, session, ctx: context });
			expect(before.some((d) => d.deviceId === session.currentClient.deviceId)).toBe(true);

			await serverRouter.handshake.leaveJudgesRoom._def._resolver!({ input: undefined, session, ctx: context });

			const after = await serverRouter.device.getDevices._def._resolver!({ input: undefined, session, ctx: context });
			expect(after.some((d) => d.deviceId === session.currentClient.deviceId)).toBe(false);
		});
	});

	// describe('judging router', () => {

	// });
});
