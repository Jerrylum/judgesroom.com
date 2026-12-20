import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { EventResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys, judgeGroupsAssignedTeams, metadata, teams } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { patchEventForApi, readEvent } from './event';
import { eq } from 'drizzle-orm';

const teamId = '550e8400-e29b-41d4-a716-446655440001';

describe('event API', () => {
	let context: ServerContext & { cleanup: () => void };
	let notifications: { path: string }[];
	let directorySyncs: number;

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		await context.db.update(metadata).set({ divisionId: 2, robotEventsSku: 'RE-VIQRC-26-1000', robotEventsEventId: 1000 });
		notifications = [];
		directorySyncs = 0;
		context.network.broadcastNotification = (notification) => {
			notifications.push({ path: notification.path });
		};
		context.directory.sync = async () => {
			directorySyncs += 1;
			return true;
		};
	});

	afterEach(() => {
		context.cleanup();
	});

	async function insertKey(keyIdHex: string, scopes: string[]) {
		const id = await hashApiKeyIdHex(keyIdHex);
		await context.db.insert(apiKeys).values({
			id: id ?? keyIdHex,
			name: 'Directory',
			scopes,
			createdAt: new Date('2026-11-29T00:00:00Z')
		});
	}

	it('returns the public event for a key with event:read', async () => {
		await insertKey('ab'.repeat(16), ['event:read']);

		expect(EventResponseSchema.parse(await readEvent(context.db, 'ab'.repeat(16)))).toEqual({
			eventName: 'Test Event',
			program: 'VIQRC',
			division: 2,
			eventGradeLevel: 'MS Only',
			judgingMethod: 'assigned',
			notebookSubmissionMethod: 'digital',
			notebookRubricScoreStep: 0.1,
			interviewRubricScoreStep: 0.1,
			judgingStep: 'beginning',
			robotEventsSku: 'RE-VIQRC-26-1000',
			robotEventsEventId: 1000
		});
	});

	it('rejects a key without event:read', async () => {
		await insertKey('ef'.repeat(16), ['teams:read']);
		expect(await readEvent(context.db, 'ef'.repeat(16))).toBeNull();
		await insertKey('cd'.repeat(16), ['event:write']);
		expect(await readEvent(context.db, 'cd'.repeat(16))).toBeNull();
	});

	it('patches event name and score steps without changing omitted fields', async () => {
		await insertKey('ab'.repeat(16), ['event:write']);

		const patched = await patchEventForApi(context, 'ab'.repeat(16), {
			eventName: 'Updated Event',
			notebookRubricScoreStep: 0.5
		});
		expect(patched.status).toBe(200);
		expect(EventResponseSchema.parse(await patched.json())).toMatchObject({
			eventName: 'Updated Event',
			judgingMethod: 'assigned',
			notebookSubmissionMethod: 'digital',
			notebookRubricScoreStep: 0.5,
			interviewRubricScoreStep: 0.1
		});
		expect(notifications.map((item) => item.path)).toEqual(['onEventSetupUpdate']);
		expect(directorySyncs).toBe(1);

		notifications.length = 0;
		directorySyncs = 0;
		const same = await patchEventForApi(context, 'ab'.repeat(16), { eventName: 'Updated Event' });
		expect(same.status).toBe(200);
		expect(notifications).toEqual([]);
		expect(directorySyncs).toBe(0);

		const empty = await patchEventForApi(context, 'ab'.repeat(16), {});
		expect(empty.status).toBe(400);
		expect(await empty.json()).toEqual({ error: 'invalid_request' });
		const extra = await patchEventForApi(context, 'ab'.repeat(16), { judgingStep: 'award_deliberations' });
		expect(await extra.json()).toEqual({ error: 'invalid_request' });

		await insertKey('cd'.repeat(16), ['event:read']);
		expect((await patchEventForApi(context, 'cd'.repeat(16), { eventName: 'Nope' })).status).toBe(401);
	});

	it('changes notebook method and reconciles notebook statuses', async () => {
		await insertKey('ab'.repeat(16), ['event:write']);
		await context.db.update(teams).set({ notebookDevelopmentStatus: 'notebook_link_broken' }).where(eq(teams.id, teamId));

		const patched = await patchEventForApi(context, 'ab'.repeat(16), { notebookSubmissionMethod: 'physical' });
		expect(patched.status).toBe(200);
		expect((await patched.json<{ notebookSubmissionMethod: string }>()).notebookSubmissionMethod).toBe('physical');
		expect((await context.db.select().from(teams).where(eq(teams.id, teamId)))[0]?.notebookDevelopmentStatus).toBe('undetermined');
		expect(notifications.map((item) => item.path)).toEqual(['onEventSetupUpdate']);
		expect(directorySyncs).toBe(0);
	});

	it('changes judging method without moving judge-group assignments', async () => {
		await insertKey('ab'.repeat(16), ['event:write']);
		await context.db.insert(judgeGroupsAssignedTeams).values({ order: 0, judgeGroupId: 'group-1', teamId });

		const patched = await patchEventForApi(context, 'ab'.repeat(16), { judgingMethod: 'walk_in' });
		expect(patched.status).toBe(200);
		expect((await patched.json<{ judgingMethod: string }>()).judgingMethod).toBe('walk_in');
		expect(await context.db.select().from(judgeGroupsAssignedTeams)).toEqual([
			{ order: 0, judgeGroupId: 'group-1', teamId }
		]);
	});
});
