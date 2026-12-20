import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { TeamsResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys, teams } from '../db/schema';
import { createTestServerContext, sampleTeamInfoAndData, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { assignTeamGroupsForApi, readTeams } from './teams';
import { eq } from 'drizzle-orm';

describe('teams API', () => {
	let context: ServerContext & { cleanup: () => void };
	let notifications: { path: string }[];

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		notifications = [];
		context.network.broadcastNotification = (notification) => {
			notifications.push({ path: notification.path });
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

	it('returns the public team directory for a key with teams:read', async () => {
		await insertKey('ab'.repeat(16), ['teams:read']);

		const listed = TeamsResponseSchema.parse(await readTeams(context.db, 'ab'.repeat(16)));
		expect(listed?.teams.map((team) => team.number)).toEqual(sampleTeamInfoAndData.map((team) => team.number).sort());
		expect(listed?.teams.find((team) => team.number === '123A')).toMatchObject({
			name: 'Robotics Team Alpha',
			school: 'Tech High School',
			absent: false
		});
		expect(JSON.stringify(listed)).not.toContain('notebook');
		expect(listed?.teams[0]).not.toHaveProperty('id');
	});

	it('rejects a key without teams:read', async () => {
		await insertKey('cd'.repeat(16), ['event:read']);
		expect(await readTeams(context.db, 'cd'.repeat(16))).toBeNull();
		await insertKey('ef'.repeat(16), ['teams:write']);
		expect(await readTeams(context.db, 'ef'.repeat(16))).toBeNull();
	});

	it('assigns teams to groups and leaves omitted teams unchanged', async () => {
		await insertKey('ab'.repeat(16), ['teams:write']);

		const assigned = await assignTeamGroupsForApi(context, 'ab'.repeat(16), [
			{ teamNumber: '123A', group: 'A' },
			{ teamNumber: '456B', group: 'Finalists' }
		]);
		expect(assigned.status).toBe(200);
		const body = TeamsResponseSchema.parse(await assigned.json());
		expect(body.teams.find((team) => team.number === '123A')?.group).toBe('A');
		expect(body.teams.find((team) => team.number === '456B')?.group).toBe('Finalists');
		expect(body.teams.find((team) => team.number === '789C')?.group).toBe('Group A');
		expect(body.teams[0]).not.toHaveProperty('id');
		expect(notifications.map((item) => item.path)).toEqual(['onEventSetupUpdate']);

		notifications.length = 0;
		const same = await assignTeamGroupsForApi(context, 'ab'.repeat(16), [{ teamNumber: '123A', group: 'A' }]);
		expect(same.status).toBe(200);
		expect(notifications).toEqual([]);

		await insertKey('cd'.repeat(16), ['teams:read']);
		expect((await assignTeamGroupsForApi(context, 'cd'.repeat(16), [{ teamNumber: '123A', group: 'B' }])).status).toBe(401);
		expect((await context.db.select().from(teams).where(eq(teams.number, '123A')))[0]?.group).toBe('A');
	});

	it('rejects duplicate team numbers, unknown teams, and invalid group names', async () => {
		await insertKey('ab'.repeat(16), ['teams:write']);

		const duplicate = await assignTeamGroupsForApi(context, 'ab'.repeat(16), [
			{ teamNumber: '123A', group: 'A' },
			{ teamNumber: '123A', group: 'B' }
		]);
		expect(duplicate.status).toBe(400);
		expect(await duplicate.json()).toEqual({ error: 'invalid_request' });

		const unknown = await assignTeamGroupsForApi(context, 'ab'.repeat(16), [{ teamNumber: '999Z', group: 'A' }]);
		expect(unknown.status).toBe(400);
		expect(await unknown.json()).toEqual({ error: 'unknown_team' });

		const invalid = await assignTeamGroupsForApi(context, 'ab'.repeat(16), [{ teamNumber: '123A', group: ' A' }]);
		expect(invalid.status).toBe(400);
		expect(await invalid.json()).toEqual({ error: 'invalid_request' });
		expect(notifications).toEqual([]);
	});
});
