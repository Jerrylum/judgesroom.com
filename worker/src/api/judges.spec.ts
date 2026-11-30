import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { JUDGES_READ_SCOPE, JUDGES_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { MAX_JUDGES_PER_ROOM, type Judge } from '@judgesroom.com/protocol/src/judging';
import { apiKeys, judgeGroups, judges, subscriptions } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { readJudges, removeJudgeForApi, replaceJudgesForApi, updateJudgeForApi } from './judges';
import { eq } from 'drizzle-orm';

const groupId = '22222222-2222-4222-8222-222222222222';
const judgeId = '11111111-1111-4111-8111-111111111111';
const otherJudgeId = '33333333-3333-4333-8333-333333333333';

function judge(id: string, name = 'Alex Chen'): Judge {
	return { id, name, groupId };
}

describe('judge API', () => {
	let context: ServerContext & { cleanup: () => void };
	let charges: number[];
	let published: Judge[][];
	let kicked: string[];
	let deviceNotifications: unknown[];

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		await context.db.insert(judgeGroups).values({ id: groupId, name: 'Group 2' });
		charges = [];
		published = [];
		kicked = [];
		deviceNotifications = [];
		context.limits.consumeWriteBudget = async (weight) => {
			charges.push(weight);
		};
		context.network.broadcastNotification = (notification) => {
			if (notification.path === 'onAllJudgesUpdate') {
				published.push(notification.input as Judge[]);
			}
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
			name: 'Judges',
			scopes,
			createdAt: new Date('2026-11-29T00:00:00Z')
		});
	}

	it('lists judges for judges:read and hides access tokens', async () => {
		await insertKey('ab'.repeat(16), [JUDGES_READ_SCOPE]);
		await context.db.insert(judges).values({ id: judgeId, name: 'Alex Chen', groupId, authToken: 'secret-token' });

		const body = await readJudges(context.db, 'ab'.repeat(16));
		expect(body).toEqual({ judges: [judge(judgeId)] });
		expect(JSON.stringify(body)).not.toContain('secret-token');

		await insertKey('cd'.repeat(16), [JUDGES_WRITE_SCOPE]);
		expect(await readJudges(context.db, 'cd'.repeat(16))).toBeNull();
	});

	it('creates a judge, then updates the name without replacing the access token', async () => {
		await insertKey('ab'.repeat(16), [JUDGES_WRITE_SCOPE]);
		const created = await updateJudgeForApi(context, 'ab'.repeat(16), judge(judgeId));
		expect(created.status).toBe(200);
		expect(await created.json()).toEqual(judge(judgeId));
		const [stored] = await context.db.select().from(judges).where(eq(judges.id, judgeId));
		expect(stored?.authToken).toBeTruthy();

		const updated = await updateJudgeForApi(context, 'ab'.repeat(16), judge(judgeId, 'Alex Rivera'));
		expect(updated.status).toBe(200);
		expect((await context.db.select().from(judges).where(eq(judges.id, judgeId)))[0]?.authToken).toBe(stored?.authToken);
		expect(published.at(-1)).toEqual([judge(judgeId, 'Alex Rivera')]);
		expect(kicked).toEqual([]);
		expect(deviceNotifications).toEqual([]);
		expect(charges).toEqual([2, 2]);
	});

	it('rejects a missing scope, an unknown group, a bad body, and a roster that is too large', async () => {
		await insertKey('ab'.repeat(16), [JUDGES_READ_SCOPE]);
		expect((await updateJudgeForApi(context, 'ab'.repeat(16), judge(judgeId))).status).toBe(401);

		await insertKey('cd'.repeat(16), [JUDGES_WRITE_SCOPE]);
		expect(await (await updateJudgeForApi(context, 'cd'.repeat(16), { ...judge(judgeId), name: ' Alex' })).json()).toEqual({
			error: 'invalid_request'
		});
		const missingGroup = await updateJudgeForApi(context, 'cd'.repeat(16), {
			...judge(judgeId),
			groupId: '44444444-4444-4444-8444-444444444444'
		});
		expect(await missingGroup.json()).toEqual({ error: 'unknown_judge_group' });

		const roster = Array.from({ length: MAX_JUDGES_PER_ROOM }, (_, index) =>
			judge(`00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
		);
		await context.db.insert(judges).values(roster.map((entry) => ({ ...entry, authToken: `token-${entry.id}` })));
		const overflow = await updateJudgeForApi(context, 'cd'.repeat(16), judge(judgeId));
		expect(await overflow.json()).toEqual({ error: 'too_many_judges' });
		expect(charges).toEqual([2, 2, 2, 2]);
	});

	it('removes one judge and replaces the roster', async () => {
		await insertKey('ab'.repeat(16), [JUDGES_WRITE_SCOPE]);
		await context.db.insert(judges).values([
			{ ...judge(judgeId), authToken: 'token-a' },
			{ ...judge(otherJudgeId, 'Blair Kim'), authToken: 'token-b' }
		]);

		await context.db.insert(subscriptions).values({ id: 'client-1', topic: 'deviceList' });

		const removed = await removeJudgeForApi(context, 'ab'.repeat(16), { judgeId });
		expect(removed.status).toBe(204);
		expect(kicked).toEqual([judgeId]);
		expect(deviceNotifications).toHaveLength(1);
		expect(await context.db.select().from(judges)).toHaveLength(1);

		kicked.length = 0;
		deviceNotifications.length = 0;
		const replaced = await replaceJudgesForApi(context, 'ab'.repeat(16), [judge(judgeId, 'Alex Chen')]);
		expect(replaced.status).toBe(200);
		expect(await replaced.json()).toEqual({ judges: [judge(judgeId)] });
		expect(kicked).toEqual([otherJudgeId]);
		expect(deviceNotifications).toHaveLength(1);
	});
});
