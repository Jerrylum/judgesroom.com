import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { JUDGE_GROUPS_READ_SCOPE, JUDGE_GROUPS_WRITE_SCOPE, JUDGES_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { MAX_JUDGE_GROUPS_PER_ROOM } from '@judgesroom.com/protocol/src/judging';
import { apiKeys, judgeGroups, judges, subscriptions } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { readJudgeGroups, reassignJudgeGroupTeamsForApi, removeJudgeGroupForApi, updateJudgeGroupForApi } from './judge-groups';
import { eq } from 'drizzle-orm';

const groupId = '22222222-2222-4222-8222-222222222222';
const otherGroupId = '44444444-4444-4444-8444-444444444444';
const judgeId = '11111111-1111-4111-8111-111111111111';
const teamA = '550e8400-e29b-41d4-a716-446655440001';
const teamB = '550e8400-e29b-41d4-a716-446655440002';

describe('judge group API', () => {
	let context: ServerContext & { cleanup: () => void };
	let charges: number[];
	let notifications: { path: string }[];
	let kicked: string[];
	let deviceNotifications: unknown[];

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		charges = [];
		notifications = [];
		kicked = [];
		deviceNotifications = [];
		context.limits.consumeWriteBudget = async (weight) => {
			charges.push(weight);
		};
		context.network.broadcastNotification = (notification) => {
			notifications.push({ path: notification.path });
		};
		context.network.kickJudge = async (id) => {
			kicked.push(id);
		};
		context.network.sendNotification = (_clientId, notification) => {
			if (notification.path === 'onDeviceListUpdate') {
				deviceNotifications.push(notification.input);
			}
		};
	});

	afterEach(() => {
		context.cleanup();
	});

	async function insertKey(keyIdHex: string, scopes: string[]) {
		const id = await hashApiKeyIdHex(keyIdHex);
		await context.db.insert(apiKeys).values({
			id: id ?? keyIdHex,
			name: 'Judge groups',
			scopes,
			createdAt: new Date('2026-11-29T00:00:00Z')
		});
	}

	it('lists groups with their judges and leaves unassigned teams out of every group', async () => {
		await insertKey('ab'.repeat(16), [JUDGE_GROUPS_READ_SCOPE]);
		await context.db.insert(judgeGroups).values({ id: groupId, name: 'Group 2' });
		await context.db.insert(judges).values({ id: judgeId, name: 'Alex Chen', groupId, authToken: 'secret-token' });

		const body = await readJudgeGroups(context.db, 'ab'.repeat(16));
		const group = body?.judgeGroups.find((item) => item.id === groupId);
		expect(group).toEqual({ id: groupId, name: 'Group 2', assignedTeams: [], judges: [{ id: judgeId, name: 'Alex Chen', groupId }] });
		expect(body?.unassignedTeams.map((team) => team.number)).toEqual(['101D', '123A', '456B', '789C']);
		expect(JSON.stringify(body)).not.toContain('secret-token');

		await insertKey('cd'.repeat(16), [JUDGE_GROUPS_WRITE_SCOPE]);
		expect(await readJudgeGroups(context.db, 'cd'.repeat(16))).toBeNull();
		await insertKey('ef'.repeat(16), [JUDGES_WRITE_SCOPE]);
		expect(await readJudgeGroups(context.db, 'ef'.repeat(16))).toBeNull();
	});

	it('creates a group and updates the name of an existing group', async () => {
		await insertKey('ab'.repeat(16), [JUDGE_GROUPS_WRITE_SCOPE]);
		const created = await updateJudgeGroupForApi(context, 'ab'.repeat(16), { id: groupId, name: 'Group 2' });
		expect(created.status).toBe(200);
		expect(await created.json()).toEqual({ id: groupId, name: 'Group 2', assignedTeams: [], judges: [] });
		expect(notifications.map((item) => item.path)).toEqual(['onEventSetupUpdate']);
		expect(charges).toEqual([2]);

		await context.db.insert(judges).values({ id: judgeId, name: 'Alex Chen', groupId, authToken: 'secret-token' });
		notifications.length = 0;
		const renamed = await updateJudgeGroupForApi(context, 'ab'.repeat(16), { id: groupId, name: 'Design' });
		expect(renamed.status).toBe(200);
		const renamedBody = await renamed.json();
		expect(renamedBody).toEqual({ id: groupId, name: 'Design', assignedTeams: [], judges: [{ id: judgeId, name: 'Alex Chen', groupId }] });
		expect(JSON.stringify(renamedBody)).not.toContain('secret-token');
		expect(notifications.map((item) => item.path)).toEqual(['onEventSetupUpdate']);
		expect(charges).toEqual([2, 2]);

		notifications.length = 0;
		const sameName = await updateJudgeGroupForApi(context, 'ab'.repeat(16), { id: groupId, name: 'Design' });
		expect(sameName.status).toBe(200);
		expect((await sameName.json()).name).toBe('Design');
		expect(notifications).toEqual([]);
		expect(charges).toEqual([2, 2, 2]);

		const invalid = await updateJudgeGroupForApi(context, 'ab'.repeat(16), { id: groupId, name: ' Group' });
		expect(await invalid.json()).toEqual({ error: 'invalid_request' });

		await insertKey('cd'.repeat(16), [JUDGE_GROUPS_READ_SCOPE]);
		expect((await updateJudgeGroupForApi(context, 'cd'.repeat(16), { id: otherGroupId, name: 'Group 3' })).status).toBe(401);
		expect((await context.db.select().from(judgeGroups).where(eq(judgeGroups.id, groupId)))[0]?.name).toBe('Design');
		expect(charges).toEqual([2, 2, 2, 2, 2]);
	});

	it('rejects a group that would exceed the room limit', async () => {
		await insertKey('ab'.repeat(16), [JUDGE_GROUPS_WRITE_SCOPE]);
		await context.db.insert(judgeGroups).values(
			Array.from({ length: MAX_JUDGE_GROUPS_PER_ROOM - 1 }, (_, index) => ({
				id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
				name: `Group ${index + 2}`
			}))
		);

		const overflow = await updateJudgeGroupForApi(context, 'ab'.repeat(16), {
			id: '00000000-0000-4000-8000-000000000020',
			name: 'Overflow'
		});
		expect(overflow.status).toBe(400);
		expect(await overflow.json()).toEqual({ error: 'too_many_judge_groups' });
		expect(charges).toEqual([2]);
		expect(notifications).toEqual([]);
		expect(await context.db.select().from(judgeGroups)).toHaveLength(MAX_JUDGE_GROUPS_PER_ROOM);

		const renamed = await updateJudgeGroupForApi(context, 'ab'.repeat(16), {
			id: '00000000-0000-4000-8000-000000000001',
			name: 'Still fits'
		});
		expect(renamed.status).toBe(200);
		expect((await renamed.json()).name).toBe('Still fits');
		expect(await context.db.select().from(judgeGroups)).toHaveLength(MAX_JUDGE_GROUPS_PER_ROOM);
		expect(charges).toEqual([2, 2]);
	});

	it('refuses to remove the last group, then removes a group and disconnects its judges', async () => {
		await insertKey('ab'.repeat(16), [JUDGE_GROUPS_WRITE_SCOPE]);
		await context.db.delete(judgeGroups);
		await context.db.insert(judgeGroups).values({ id: groupId, name: 'Only group' });
		await context.db.insert(judges).values({ id: judgeId, name: 'Alex Chen', groupId, authToken: 'secret-token' });

		const denied = await removeJudgeGroupForApi(context, 'ab'.repeat(16), { judgeGroupId: groupId });
		expect(await denied.json()).toEqual({ error: 'last_judge_group' });
		expect(charges).toEqual([4]);
		expect(kicked).toEqual([]);
		expect(await context.db.select().from(judges)).toHaveLength(1);

		await context.db.insert(judgeGroups).values({ id: otherGroupId, name: 'Group 2' });
		await context.db.insert(subscriptions).values({ id: 'client-1', topic: 'deviceList' });
		const removed = await removeJudgeGroupForApi(context, 'ab'.repeat(16), { judgeGroupId: groupId });
		expect(removed.status).toBe(204);
		expect(kicked).toEqual([judgeId]);
		expect(deviceNotifications).toHaveLength(1);
		expect(await context.db.select().from(judges)).toHaveLength(0);
		expect((await context.db.select().from(judgeGroups)).map((group) => group.id)).toEqual([otherGroupId]);
		expect(notifications.map((item) => item.path)).toEqual(['onEventSetupUpdate']);
		expect(charges).toEqual([4, 4]);

		const missing = await removeJudgeGroupForApi(context, 'ab'.repeat(16), { judgeGroupId: groupId });
		expect(missing.status).toBe(204);
		expect(charges).toEqual([4, 4, 4]);
		expect(kicked).toEqual([judgeId]);
	});

	it('reassigns one or many teams and rejects unknown teams, unknown groups, and duplicate teams', async () => {
		await insertKey('ab'.repeat(16), [JUDGE_GROUPS_WRITE_SCOPE]);
		await context.db.insert(judgeGroups).values([
			{ id: groupId, name: 'Group 2' },
			{ id: otherGroupId, name: 'Group 3' }
		]);

		const moved = await reassignJudgeGroupTeamsForApi(context, 'ab'.repeat(16), [
			{ teamId: teamA, toJudgeGroupId: groupId },
			{ teamId: teamB, toJudgeGroupId: otherGroupId }
		]);
		expect(moved.status).toBe(200);
		const body = (await moved.json()) as {
			judgeGroups: { id: string; assignedTeams: { id: string; number: string }[] }[];
			unassignedTeams: { number: string }[];
		};
		expect(body.judgeGroups.find((group) => group.id === groupId)?.assignedTeams).toEqual([{ id: teamA, number: '123A' }]);
		expect(body.judgeGroups.find((group) => group.id === otherGroupId)?.assignedTeams).toEqual([{ id: teamB, number: '456B' }]);
		expect(body.unassignedTeams.map((team) => team.number)).toEqual(['101D', '789C']);
		expect(notifications.map((item) => item.path)).toEqual(['onReassignTeams']);
		expect(charges).toEqual([1, 8]);

		notifications.length = 0;
		const samePlace = await reassignJudgeGroupTeamsForApi(context, 'ab'.repeat(16), [{ teamId: teamA, toJudgeGroupId: groupId }]);
		expect(samePlace.status).toBe(200);
		expect(notifications).toEqual([]);
		expect(charges).toEqual([1, 8, 1, 4]);

		const unknownTeam = await reassignJudgeGroupTeamsForApi(context, 'ab'.repeat(16), [
			{ teamId: '55555555-5555-4555-8555-555555555555', toJudgeGroupId: groupId }
		]);
		expect(await unknownTeam.json()).toEqual({ error: 'unknown_team' });
		const unknownGroup = await reassignJudgeGroupTeamsForApi(context, 'ab'.repeat(16), [
			{ teamId: teamA, toJudgeGroupId: '66666666-6666-4666-8666-666666666666' }
		]);
		expect(await unknownGroup.json()).toEqual({ error: 'unknown_judge_group' });
		const duplicate = await reassignJudgeGroupTeamsForApi(context, 'ab'.repeat(16), [
			{ teamId: teamA, toJudgeGroupId: groupId },
			{ teamId: teamA, toJudgeGroupId: otherGroupId }
		]);
		expect(await duplicate.json()).toEqual({ error: 'invalid_request' });
		expect(charges).toEqual([1, 8, 1, 4, 1, 4, 1, 4, 1, 8]);
	});
});
