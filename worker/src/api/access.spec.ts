import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { ACCESS_READ_SCOPE, ACCESS_WRITE_SCOPE, JUDGES_READ_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { AccessResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { apiKeys, judges, metadata } from '../db/schema';
import { createTestServerContext, seedTestDatabase } from '../test-utils';
import type { ServerContext } from '../server-router';
import { hashApiKeyIdHex } from '../api-token';
import { getJudgeAdvisorAuthToken } from '../access/tokens';
import { patchAccessForApi, readAccess, rotateAccessForApi } from './access';
import { readJudges } from './judges';
import { eq } from 'drizzle-orm';

const judgeId = '11111111-1111-4111-8111-111111111111';
const groupId = 'group-1';
const roomId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('access API', () => {
	let context: ServerContext & { cleanup: () => void };
	let notifications: { path: string }[];
	let kickedAll: number;
	let kickedAdvisors: number;
	let kickedJudges: string[];

	beforeEach(async () => {
		context = createTestServerContext();
		await seedTestDatabase(context);
		await context.db.insert(judges).values({ id: judgeId, name: 'Alex Chen', groupId, authToken: 'secret-token' });
		notifications = [];
		kickedAll = 0;
		kickedAdvisors = 0;
		kickedJudges = [];
		context.network.broadcastNotification = (notification) => {
			notifications.push({ path: notification.path });
		};
		const kickAllClients = context.network.kickAllClients.bind(context.network);
		context.network.kickAllClients = async () => {
			kickedAll += 1;
			await kickAllClients();
		};
		const kickJudgeAdvisors = context.network.kickJudgeAdvisors.bind(context.network);
		context.network.kickJudgeAdvisors = async () => {
			kickedAdvisors += 1;
			await kickJudgeAdvisors();
		};
		const kickJudge = context.network.kickJudge.bind(context.network);
		context.network.kickJudge = async (id) => {
			kickedJudges.push(id);
			await kickJudge(id);
		};
	});

	afterEach(() => {
		context.cleanup();
	});

	async function insertKey(keyIdHex: string, scopes: string[]) {
		const id = await hashApiKeyIdHex(keyIdHex);
		await context.db.insert(apiKeys).values({
			id: id ?? keyIdHex,
			name: 'Access',
			scopes,
			createdAt: new Date('2026-11-29T00:00:00Z')
		});
	}

	async function enableAccessControl() {
		await context.db.update(metadata).set({ accessControlEnabled: true });
	}

	it('returns the room id and null tokens while access control is off', async () => {
		await insertKey('ab'.repeat(16), [ACCESS_READ_SCOPE]);
		const listed = AccessResponseSchema.parse(await readAccess(context, 'ab'.repeat(16), roomId));
		expect(listed).toEqual({
			roomId,
			accessControlEnabled: false,
			judgeAdvisor: { authToken: null },
			judges: [{ id: judgeId, name: 'Alex Chen', authToken: null }]
		});
		expect(JSON.stringify(listed)).not.toContain('secret-token');
	});

	it('returns join-link tokens while access control is on', async () => {
		await insertKey('ab'.repeat(16), [ACCESS_READ_SCOPE]);
		await enableAccessControl();
		const listed = AccessResponseSchema.parse(await readAccess(context, 'ab'.repeat(16), roomId));
		expect(listed.accessControlEnabled).toBe(true);
		expect(listed.judgeAdvisor.authToken).toBe(await getJudgeAdvisorAuthToken(context.db));
		expect(listed.judges).toEqual([{ id: judgeId, name: 'Alex Chen', authToken: 'secret-token' }]);
	});

	it('keeps tokens off the judges roster', async () => {
		await insertKey('ab'.repeat(16), [JUDGES_READ_SCOPE]);
		await enableAccessControl();
		const body = await readJudges(context.db, 'ab'.repeat(16));
		expect(JSON.stringify(body)).not.toContain('secret-token');
	});

	it('turns access control on, issues a new Judge Advisor token, and disconnects every client', async () => {
		await insertKey('ab'.repeat(16), [ACCESS_WRITE_SCOPE]);
		const previous = await getJudgeAdvisorAuthToken(context.db);
		const response = await patchAccessForApi(context, 'ab'.repeat(16), { accessControlEnabled: true }, roomId);
		expect(response.status).toBe(200);
		const body = AccessResponseSchema.parse(await response.json());
		expect(body.accessControlEnabled).toBe(true);
		expect(body.judgeAdvisor.authToken).toBeTruthy();
		expect(body.judgeAdvisor.authToken).not.toBe(previous);
		expect(body.judges[0]?.authToken).toBe('secret-token');
		expect(kickedAll).toBe(1);
		expect(notifications.map((item) => item.path)).toContain('onEventSetupUpdate');
	});

	it('turns access control off and hides tokens', async () => {
		await insertKey('ab'.repeat(16), [ACCESS_WRITE_SCOPE]);
		await enableAccessControl();
		const response = await patchAccessForApi(context, 'ab'.repeat(16), { accessControlEnabled: false }, roomId);
		expect(response.status).toBe(200);
		const body = AccessResponseSchema.parse(await response.json());
		expect(body).toEqual({
			roomId,
			accessControlEnabled: false,
			judgeAdvisor: { authToken: null },
			judges: [{ id: judgeId, name: 'Alex Chen', authToken: null }]
		});
		expect(kickedAll).toBe(1);
		expect((await context.db.select().from(judges).where(eq(judges.id, judgeId)))[0]?.authToken).toBe('secret-token');
	});

	it('leaves tokens and sessions unchanged when the access-control setting is already the requested value', async () => {
		await insertKey('ab'.repeat(16), [ACCESS_WRITE_SCOPE]);
		const previous = await getJudgeAdvisorAuthToken(context.db);
		const response = await patchAccessForApi(context, 'ab'.repeat(16), { accessControlEnabled: false }, roomId);
		expect(response.status).toBe(200);
		expect(await getJudgeAdvisorAuthToken(context.db)).toBe(previous);
		expect(kickedAll).toBe(0);
		expect(notifications).toEqual([]);
	});

	it('rotates a judge token and the Judge Advisor token, and disconnects the matching devices', async () => {
		await insertKey('ab'.repeat(16), [ACCESS_WRITE_SCOPE]);
		await enableAccessControl();
		const previousJudge = 'secret-token';
		const previousAdvisor = await getJudgeAdvisorAuthToken(context.db);

		const judgeRotated = await rotateAccessForApi(context, 'ab'.repeat(16), { judgeId }, roomId);
		expect(judgeRotated.status).toBe(200);
		const afterJudge = AccessResponseSchema.parse(await judgeRotated.json());
		expect(afterJudge.judges[0]?.authToken).toBeTruthy();
		expect(afterJudge.judges[0]?.authToken).not.toBe(previousJudge);
		expect(afterJudge.judgeAdvisor.authToken).toBe(previousAdvisor);
		expect(kickedJudges).toEqual([judgeId]);

		const advisorRotated = await rotateAccessForApi(context, 'ab'.repeat(16), { target: 'judge_advisor' }, roomId);
		expect(advisorRotated.status).toBe(200);
		const afterAdvisor = AccessResponseSchema.parse(await advisorRotated.json());
		expect(afterAdvisor.judgeAdvisor.authToken).toBeTruthy();
		expect(afterAdvisor.judgeAdvisor.authToken).not.toBe(previousAdvisor);
		expect(kickedAdvisors).toBe(1);
	});

	it('rejects rotation while access control is off, an unknown judge, a bad body, and a missing scope', async () => {
		await insertKey('ab'.repeat(16), [ACCESS_WRITE_SCOPE]);
		const disabled = await rotateAccessForApi(context, 'ab'.repeat(16), { judgeId }, roomId);
		expect(disabled.status).toBe(400);
		expect(await disabled.json()).toEqual({ error: 'access_control_disabled' });

		await enableAccessControl();
		const unknown = await rotateAccessForApi(
			context,
			'ab'.repeat(16),
			{
				judgeId: '22222222-2222-4222-8222-222222222222'
			},
			roomId
		);
		expect(unknown.status).toBe(400);
		expect(await unknown.json()).toEqual({ error: 'unknown_judge' });

		const bad = await patchAccessForApi(context, 'ab'.repeat(16), { accessControlEnabled: true, extra: true }, roomId);
		expect(bad.status).toBe(400);
		expect(await bad.json()).toEqual({ error: 'invalid_request' });

		await insertKey('cd'.repeat(16), [ACCESS_READ_SCOPE]);
		expect(await readAccess(context, 'cd'.repeat(16), roomId)).not.toBeNull();
		expect((await patchAccessForApi(context, 'cd'.repeat(16), { accessControlEnabled: false }, roomId)).status).toBe(401);
		expect(await readAccess(context, 'ab'.repeat(16), roomId)).toBeNull();
		expect((await rotateAccessForApi(context, 'ee'.repeat(16), { target: 'judge_advisor' }, roomId)).status).toBe(401);
	});
});
