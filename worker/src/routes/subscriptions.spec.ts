import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { subscriptions } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { shouldClearTopicsOnSocketClose, subscribeJudgeGroupTopic } from './subscriptions';

describe('shouldClearTopicsOnSocketClose', () => {
	it('clears topics when the closing socket is the only one tagged with that clientId', () => {
		const closing = {} as WebSocket;
		expect(shouldClearTopicsOnSocketClose([closing], closing)).toBe(true);
		expect(shouldClearTopicsOnSocketClose([], closing)).toBe(true);
	});

	it('keeps topics when another socket still holds the same clientId', () => {
		const closing = {} as WebSocket;
		const replacement = {} as WebSocket;
		expect(shouldClearTopicsOnSocketClose([closing, replacement], closing)).toBe(false);
		expect(shouldClearTopicsOnSocketClose([replacement], closing)).toBe(false);
	});
});

describe('subscribeJudgeGroupTopic', () => {
	let context: ServerContext & { cleanup: () => void };

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
	});

	afterEach(() => {
		context.cleanup();
	});

	it('subscribes to groups that exist and skips a group that was deleted', async () => {
		const present = await subscribeJudgeGroupTopic(
			context.db,
			'client-1',
			['group-1', 'deleted-group'],
			'reviewedTeams',
			true
		);

		expect(present).toEqual(['group-1']);
		const rows = await context.db.select().from(subscriptions).where(eq(subscriptions.id, 'client-1'));
		expect(rows).toEqual([{ id: 'client-1', judgeGroupId: 'group-1', topic: 'reviewedTeams' }]);
	});

	it('clears the previous subscription when every requested group is gone', async () => {
		await subscribeJudgeGroupTopic(context.db, 'client-1', ['group-1'], 'awardRankings', true);

		const present = await subscribeJudgeGroupTopic(context.db, 'client-1', ['deleted-group'], 'awardRankings', true);

		expect(present).toEqual([]);
		const rows = await context.db.select().from(subscriptions).where(eq(subscriptions.id, 'client-1'));
		expect(rows).toEqual([]);
	});
});
