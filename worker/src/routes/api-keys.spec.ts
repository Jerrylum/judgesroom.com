import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import type { AnyRouter, Session } from '@jerrylum/wrpc/server';
import { metadata } from '../db/schema';
import { serverRouter } from '../server-router';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { Authentication } from '../access/authentication';
import { getJudgeAdvisorAuthToken, resolveClientAuthentication } from '../access/tokens';
import { apiKeyLabel, decodeApiToken, hashApiKeyIdHex } from '../api-token';
import { MAX_API_KEYS_PER_ROOM, TOO_MANY_API_KEYS } from '@judgesroom.com/protocol/src/api-key';

describe('API key management', () => {
	let context: ServerContext & { cleanup: () => void };
	const session = {
		roomId: 'test-room',
		currentClient: { clientId: 'client', deviceId: 'device', deviceName: 'Device' }
	} as Session<AnyRouter>;

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
	});

	afterEach(() => {
		context.cleanup();
	});

	it('creates a token for this object id, lists the key without the token, and revokes it', async () => {
		const created = await serverRouter.apiKeys.createApiKey._def._resolver!({
			input: { name: 'Award slides', scopes: ['award_winners:read'] },
			session,
			ctx: context
		});

		expect(created.token.includes('test-room')).toBe(false);
		expect(created.token.includes(context.network.durableObjectIdHex)).toBe(false);
		const decoded = decodeApiToken(created.token);
		expect(decoded?.durableObjectIdHex).toBe(context.network.durableObjectIdHex);
		expect(created.key.id).toBe(await hashApiKeyIdHex(decoded?.keyIdHex ?? ''));
		expect(apiKeyLabel(created.key.id)).toBe(apiKeyLabel((await hashApiKeyIdHex(decoded?.keyIdHex ?? '')) ?? ''));
		expect(apiKeyLabel(created.key.id)).not.toBe(decoded?.keyIdHex.slice(0, 8));
		expect(created.key.name).toBe('Award slides');
		expect(created.key.scopes).toEqual(['award_winners:read']);

		const listed = await serverRouter.apiKeys.listApiKeys._def._resolver!({
			input: undefined,
			session,
			ctx: context
		});
		expect(listed).toEqual([created.key]);
		expect(JSON.stringify(listed)).not.toContain(created.token);
		expect(JSON.stringify(listed)).not.toContain(decoded?.keyIdHex);

		await serverRouter.apiKeys.revokeApiKey._def._resolver!({
			input: { id: created.key.id },
			session,
			ctx: context
		});
		const after = await serverRouter.apiKeys.listApiKeys._def._resolver!({
			input: undefined,
			session,
			ctx: context
		});
		expect(after).toEqual([]);
	});

	it('lets a Judge Advisor manage keys when access control is on, and rejects a judge', async () => {
		await context.db.update(metadata).set({ accessControlEnabled: true });
		await expect(
			serverRouter.apiKeys.listApiKeys._def._resolver!({
				input: undefined,
				session,
				ctx: context
			})
		).rejects.toThrow(/Judge Advisor/);

		const token = await getJudgeAdvisorAuthToken(context.db);
		const authentication = await resolveClientAuthentication(context.db, token ?? '');
		const jaContext = { ...context, auth: Authentication.withFixture(authentication!) };
		const created = await serverRouter.apiKeys.createApiKey._def._resolver!({
			input: { name: 'OBS', scopes: ['award_winners:read'] },
			session,
			ctx: jaContext
		});
		expect(decodeApiToken(created.token)?.durableObjectIdHex).toBe(context.network.durableObjectIdHex);
	});

	it('keeps the selected scopes and stores them in catalog order', async () => {
		const created = await serverRouter.apiKeys.createApiKey._def._resolver!({
			input: { name: 'Directory', scopes: ['award_winners:read', 'teams:read', 'event:read'] },
			session,
			ctx: context
		});
		expect(created.key.scopes).toEqual(['event:read', 'teams:read', 'award_winners:read']);
	});

	it('refuses an 11th API key and allows another after one is revoked', async () => {
		for (let index = 0; index < MAX_API_KEYS_PER_ROOM; index += 1) {
			await serverRouter.apiKeys.createApiKey._def._resolver!({
				input: { name: `Key ${index}`, scopes: ['event:read'] },
				session,
				ctx: context
			});
		}

		await expect(
			serverRouter.apiKeys.createApiKey._def._resolver!({
				input: { name: 'One more', scopes: ['event:read'] },
				session,
				ctx: context
			})
		).rejects.toMatchObject({ code: TOO_MANY_API_KEYS });

		const listed = await serverRouter.apiKeys.listApiKeys._def._resolver!({
			input: undefined,
			session,
			ctx: context
		});
		expect(listed).toHaveLength(MAX_API_KEYS_PER_ROOM);

		await serverRouter.apiKeys.revokeApiKey._def._resolver!({
			input: { id: listed[0].id },
			session,
			ctx: context
		});
		const created = await serverRouter.apiKeys.createApiKey._def._resolver!({
			input: { name: 'Replacement', scopes: ['event:read'] },
			session,
			ctx: context
		});
		expect(created.key.name).toBe('Replacement');
	});
});
