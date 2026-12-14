import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { judgeGroupsAssignedTeams } from '../db/schema';
import type { ServerContext } from '../server-router';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import { getJudgeGroups, upsertJudgeGroup } from './judge-group';

describe('getJudgeGroups order', () => {
	let context: ServerContext & { cleanup: () => void };

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
	});

	afterEach(() => {
		context.cleanup();
	});

	it('appends newly created groups after existing ones', async () => {
		await upsertJudgeGroup(context.db, 'group-later', 'Later');
		await context.db.insert(judgeGroupsAssignedTeams).values({
			order: 0,
			judgeGroupId: 'group-later',
			teamId: '550e8400-e29b-41d4-a716-446655440001'
		});
		await upsertJudgeGroup(context.db, 'group-last', 'Last');

		const groups = await getJudgeGroups(context.db);
		expect(groups.map((group) => group.id)).toEqual(['group-1', 'group-later', 'group-last']);
		expect(groups.find((group) => group.id === 'group-later')?.assignedTeams).toEqual(['550e8400-e29b-41d4-a716-446655440001']);
	});
});