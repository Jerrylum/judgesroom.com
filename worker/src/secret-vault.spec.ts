import { metadata } from './db/schema';
import { getEssentialData } from './routes/essential';
import { readRobotEventsApiToken, writeRobotEventsApiToken } from './secret-vault';
import { createTestServerContext, seedTestDatabase } from './test-utils';
import { afterEach, describe, expect, it } from 'vitest';

const TOKEN = 'room-vex-events-api-token';

describe('SecretVault', () => {
	let context: ReturnType<typeof createTestServerContext>;

	afterEach(() => {
		context?.cleanup();
	});

	it('stores one VEX Events API Token and removes it when cleared', async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		expect(await readRobotEventsApiToken(context.db)).toBe('');

		await writeRobotEventsApiToken(context.db, TOKEN);
		expect(await readRobotEventsApiToken(context.db)).toBe(TOKEN);
		await writeRobotEventsApiToken(context.db, 'next-token');
		expect(await readRobotEventsApiToken(context.db)).toBe('next-token');
		await writeRobotEventsApiToken(context.db, '');
		expect(await readRobotEventsApiToken(context.db)).toBe('');
	});

	it('stays out of essential data and survives a metadata rewrite', async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		await writeRobotEventsApiToken(context.db, TOKEN);

		const essential = await getEssentialData(context.db);
		expect(JSON.stringify(essential).includes(TOKEN)).toBe(false);

		await context.db.delete(metadata);
		await context.db.insert(metadata).values({
			eventName: 'Test Event',
			program: 'VIQRC',
			eventGradeLevel: 'MS Only',
			judgingMethod: 'assigned',
			judgingStep: 'beginning',
			accessControlEnabled: false
		});
		expect(await readRobotEventsApiToken(context.db)).toBe(TOKEN);
	});
});
