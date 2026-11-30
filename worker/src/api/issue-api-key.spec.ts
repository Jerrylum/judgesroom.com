import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { generateAuthToken } from '@judgesroom.com/protocol/src/access';
import { MAX_API_KEYS_PER_ROOM } from '@judgesroom.com/protocol/src/api-key';
import { decodeApiToken } from '../api-token';
import { metadata, apiKeys, judges } from '../db/schema';
import { getJudgeAdvisorAuthToken } from '../access/tokens';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { createApiKeyFromJoin } from './issue-api-key';

const groupId = 'group-1';

describe('create an API key from a join link', () => {
	let context: ServerContext & { cleanup: () => void };
	let charges: number[];

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		charges = [];
		context.limits.consumeWriteBudget = async (weight) => {
			charges.push(weight);
		};
	});

	afterEach(() => {
		context.cleanup();
	});

	it('creates a key from the room id when access control is off', async () => {
		const response = await createApiKeyFromJoin(context, {
			name: 'Roster setup',
			scopes: ['judges:write', 'event:read'],
			auth: 'ignored-when-open'
		});
		expect(response.status).toBe(200);
		const body = (await response.json()) as { token: string; key: { name: string; scopes: string[] } };
		expect(body.key.name).toBe('Roster setup');
		expect(body.key.scopes).toEqual(['event:read', 'judges:write']);
		expect(decodeApiToken(body.token)?.durableObjectIdHex).toBe(context.network.durableObjectIdHex);
		expect(charges).toEqual([2]);
	});

	it('requires the Judge Advisor token when access control is on', async () => {
		await context.db.update(metadata).set({ accessControlEnabled: true });
		const judgeToken = generateAuthToken();
		await context.db.insert(judges).values({ id: 'judge-1', name: 'Alex', groupId, authToken: judgeToken });

		const missing = await createApiKeyFromJoin(context, { name: 'Roster setup', scopes: ['event:read'] });
		expect(missing.status).toBe(401);
		const asJudge = await createApiKeyFromJoin(context, { name: 'Roster setup', scopes: ['event:read'], auth: judgeToken });
		expect(asJudge.status).toBe(401);
		expect(await context.db.select().from(apiKeys)).toHaveLength(0);

		const advisor = await getJudgeAdvisorAuthToken(context.db);
		const created = await createApiKeyFromJoin(context, { name: 'Roster setup', scopes: ['event:read'], auth: advisor });
		expect(created.status).toBe(200);
		expect(charges).toEqual([2, 2, 2]);
	});

	it('does not charge a body that fails the schema, and refuses an 11th key', async () => {
		const invalid = await createApiKeyFromJoin(context, { name: '', scopes: [] });
		expect(invalid.status).toBe(400);
		expect(await invalid.json()).toEqual({ error: 'invalid_request' });

		for (let index = 0; index < MAX_API_KEYS_PER_ROOM; index += 1) {
			await context.db.insert(apiKeys).values({
				id: index.toString(16).padStart(64, '0'),
				name: `Key ${index}`,
				scopes: ['event:read'],
				createdAt: new Date()
			});
		}
		const overflow = await createApiKeyFromJoin(context, { name: 'One more', scopes: ['event:read'] });
		expect(overflow.status).toBe(400);
		expect(await overflow.json()).toEqual({ error: 'too_many_api_keys' });
		expect(await context.db.select().from(apiKeys)).toHaveLength(MAX_API_KEYS_PER_ROOM);
		expect(charges).toEqual([2]);
	});
});
