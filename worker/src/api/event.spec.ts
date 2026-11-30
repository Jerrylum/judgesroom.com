import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { EventResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys, metadata } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { readEvent } from './event';

describe('event API', () => {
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

	it('returns the public event for a key with event:read', async () => {
		await insertKey('ab'.repeat(16), ['event:read']);

		expect(EventResponseSchema.parse(await readEvent(context.db, 'ab'.repeat(16)))).toEqual({
			eventName: 'Test Event',
			program: 'VIQRC',
			division: 2,
			eventGradeLevel: 'MS Only',
			judgingMethod: 'assigned',
			notebookSubmissionMethod: 'digital',
			judgingStep: 'beginning',
			robotEventsSku: 'RE-VIQRC-26-1000',
			robotEventsEventId: 1000
		});
	});

	it('rejects a key without event:read', async () => {
		await insertKey('ef'.repeat(16), ['teams:read']);
		expect(await readEvent(context.db, 'ef'.repeat(16))).toBeNull();
	});
});
