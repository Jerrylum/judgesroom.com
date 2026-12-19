import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { ROBOTEVENTS_READ_SCOPE, ROBOTEVENTS_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { apiKeys } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { readRobotEventsApiToken } from '../secret-vault';
import { readRobotEventsApiTokenStatus, setRobotEventsApiTokenForApi } from './robotevents-token';

describe('VEX Events token API', () => {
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
			name: 'VEX Events',
			scopes,
			createdAt: new Date('2026-11-29T00:00:00Z')
		});
	}

	it('reports whether a room token is set without returning it', async () => {
		await insertKey('ef'.repeat(16), [ROBOTEVENTS_READ_SCOPE]);
		expect(await readRobotEventsApiTokenStatus(context.db, 'ef'.repeat(16))).toEqual({ configured: false });

		await insertKey('ab'.repeat(16), [ROBOTEVENTS_WRITE_SCOPE]);
		await setRobotEventsApiTokenForApi(context, 'ab'.repeat(16), { token: 'room-token' });

		const status = await readRobotEventsApiTokenStatus(context.db, 'ef'.repeat(16));
		expect(status).toEqual({ configured: true });
		expect(JSON.stringify(status)).not.toContain('room-token');
	});

	it('rejects a status read without robotevents:read', async () => {
		await insertKey('cd'.repeat(16), [ROBOTEVENTS_WRITE_SCOPE]);
		expect(await readRobotEventsApiTokenStatus(context.db, 'cd'.repeat(16))).toBeNull();
	});

	it('saves a room token and never returns it', async () => {
		await insertKey('ab'.repeat(16), [ROBOTEVENTS_WRITE_SCOPE]);

		const saved = await setRobotEventsApiTokenForApi(context, 'ab'.repeat(16), { token: '  room-token  ' });
		expect(saved.status).toBe(200);
		expect(await saved.json()).toEqual({ configured: true });
		expect(await readRobotEventsApiToken(context.db)).toBe('room-token');
	});

	it('clears the room token when token is empty', async () => {
		await insertKey('ab'.repeat(16), [ROBOTEVENTS_WRITE_SCOPE]);
		await setRobotEventsApiTokenForApi(context, 'ab'.repeat(16), { token: 'room-token' });

		const cleared = await setRobotEventsApiTokenForApi(context, 'ab'.repeat(16), { token: '' });
		expect(cleared.status).toBe(200);
		expect(await cleared.json()).toEqual({ configured: false });
		expect(await readRobotEventsApiToken(context.db)).toBe('');
	});

	it('rejects a key without robotevents:write and an invalid token', async () => {
		await insertKey('cd'.repeat(16), ['event:read']);
		const denied = await setRobotEventsApiTokenForApi(context, 'cd'.repeat(16), { token: 'room-token' });
		expect(denied.status).toBe(401);
		expect(await readRobotEventsApiToken(context.db)).toBe('');

		await insertKey('ab'.repeat(16), [ROBOTEVENTS_WRITE_SCOPE]);
		const invalid = await setRobotEventsApiTokenForApi(context, 'ab'.repeat(16), { token: 'room token' });
		expect(invalid.status).toBe(400);
		expect(await invalid.json()).toEqual({ error: 'invalid_request' });
		expect(await readRobotEventsApiToken(context.db)).toBe('');
	});
});
