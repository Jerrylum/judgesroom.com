import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { EventResponseSchema, TeamsResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys, metadata } from './db/schema';
import { createTestServerContext, sampleTeamInfoAndData, seedTestDatabase } from './test-utils';
import type { ServerContext } from './server-router';
import { hashApiKeyIdHex } from './api-token';
import { readEvent, readTeams } from './room-reads';

describe('event and teams API', () => {
	let context: ServerContext & { cleanup: () => void };

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		await context.db.update(metadata).set({ divisionId: 2, robotEventsSku: 'RE-VIQRC-26-1000', robotEventsEventId: 1000 });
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

	it('returns the public event and the team directory for a key that has both scopes', async () => {
		await insertKey('ab'.repeat(16), ['event:read', 'teams:read']);

		expect(EventResponseSchema.parse(await readEvent(context.db, 'ab'.repeat(16)))).toEqual({
			eventName: 'Test Event',
			program: 'VIQRC',
			division: 2,
			eventGradeLevel: 'MS Only',
			judgingMethod: 'assigned',
			judgingStep: 'beginning',
			robotEventsSku: 'RE-VIQRC-26-1000',
			robotEventsEventId: 1000
		});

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

	it('rejects a key that does not have the requested scope', async () => {
		await insertKey('cd'.repeat(16), ['event:read']);
		expect(await readTeams(context.db, 'cd'.repeat(16))).toBeNull();
		expect(await readEvent(context.db, 'cd'.repeat(16))).toMatchObject({ eventName: 'Test Event' });

		await insertKey('ef'.repeat(16), ['teams:read']);
		expect(await readEvent(context.db, 'ef'.repeat(16))).toBeNull();
		expect(await readTeams(context.db, 'ef'.repeat(16))).not.toBeNull();
	});
});
