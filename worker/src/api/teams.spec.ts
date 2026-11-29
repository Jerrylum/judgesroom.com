import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { TeamsResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys } from '../db/schema';
import { createTestServerContext, sampleTeamInfoAndData, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { readTeams } from './teams';

describe('teams API', () => {
	let context: ServerContext & { cleanup: () => void };

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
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

		const teams = TeamsResponseSchema.parse(await readTeams(context.db, 'ab'.repeat(16)));
		expect(teams?.teams.map((team) => team.number)).toEqual(sampleTeamInfoAndData.map((team) => team.number).sort());
		expect(teams?.teams.find((team) => team.number === '123A')).toMatchObject({
			name: 'Robotics Team Alpha',
			school: 'Tech High School',
			absent: false
		});
		expect(JSON.stringify(teams)).not.toContain('notebook');
		expect(teams?.teams[0]).not.toHaveProperty('id');
	});

	it('rejects a key without teams:read', async () => {
		await insertKey('cd'.repeat(16), ['event:read']);
		expect(await readTeams(context.db, 'cd'.repeat(16))).toBeNull();
	});
});
