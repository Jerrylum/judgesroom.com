import { describe, expect, it } from 'vitest';
import { encodeApiToken } from '../api-token';
import type { RoomApiNamespace } from './room-api';
import { roomApi } from './app';
import type { RoomApiCall, RoomApiStub } from './dispatch';
import { ROOM_API_DESCRIPTION, withRequestOrigin } from './description';
import type { RobotEventsFetchStub } from './robotevents-fetch';

const roomId = '11'.repeat(32);

function namespace(): RoomApiNamespace<RoomApiStub> & { calls: string[] } {
	const calls: string[] = [];
	return {
		calls,
		idFromString(id: string) {
			if (id !== roomId) {
				throw new Error('invalid durable object id');
			}
			return { name: undefined };
		},
		idFromName(name: string) {
			calls.push(`name:${name}`);
			return { name };
		},
		get() {
			const stub: RoomApiStub & RobotEventsFetchStub = {
				handleApiRequest: async (call: RoomApiCall) => {
					calls.push(call.operation);
					switch (call.operation) {
						case 'getEvent':
							return Response.json({ eventName: 'Room' });
						case 'patchEvent':
							return Response.json({ eventName: 'Room' });
						case 'getTeams':
							return Response.json({ teams: [] });
						case 'assignTeamGroups':
							return Response.json({ teams: [] });
						case 'getAwards':
							return Response.json({
								performance_awards: [],
								judged_awards: [],
								volunteer_nominated_awards: []
							});
						case 'replaceAwards':
							return Response.json({
								performance_awards: [],
								judged_awards: [],
								volunteer_nominated_awards: []
							});
						case 'getAwardWinners':
							return Response.json({ awards: [] });
						case 'getJudges':
							return Response.json({ judges: [] });
						case 'updateJudge':
							return Response.json({
								id: '11111111-1111-4111-8111-111111111111',
								name: 'Alex Chen',
								groupId: '22222222-2222-4222-8222-222222222222'
							});
						case 'removeJudge':
							return new Response(null, { status: 204 });
						case 'replaceJudges':
							return Response.json({ judges: [] });
						case 'getJudgeGroups':
							return Response.json({ judgeGroups: [], unassignedTeams: [] });
						case 'updateJudgeGroup':
							return Response.json({
								id: '22222222-2222-4222-8222-222222222222',
								name: 'Group 1',
								assignedTeams: [],
								judges: []
							});
						case 'removeJudgeGroup':
							return new Response(null, { status: 204 });
						case 'reassignJudgeGroupTeams':
							return Response.json({ judgeGroups: [], unassignedTeams: [] });
						case 'getAccess':
							return Response.json({
								roomId: 'Ab3-_xY9QRstuvW012',
								accessControlEnabled: false,
								judgeAdvisor: { authToken: null },
								judges: []
							});
						case 'patchAccess':
							return Response.json({
								roomId: 'Ab3-_xY9QRstuvW012',
								accessControlEnabled: true,
								judgeAdvisor: { authToken: 'JaTokenExmpl' },
								judges: []
							});
						case 'rotateAccess':
							return Response.json({
								roomId: 'Ab3-_xY9QRstuvW012',
								accessControlEnabled: true,
								judgeAdvisor: { authToken: 'JaTokenNew01' },
								judges: []
							});
						case 'getRobotEventsApiTokenStatus':
							return Response.json({ configured: false });
						case 'setRobotEventsApiToken':
							return Response.json({ configured: true });
						case 'createApiKeyFromJoin':
							return Response.json({
								token: 'jr_test',
								key: { id: 'ab'.repeat(32), name: 'Roster setup', scopes: ['event:read'], createdAt: 0, lastUsedAt: null }
							});
					}
				},
				isAuthenticated: async () => {
					calls.push('isAuthenticated');
					return false;
				},
				getRoomRobotEventsApiToken: async () => {
					calls.push('getRoomRobotEventsApiToken');
					return '';
				}
			};
			return stub;
		}
	};
}

describe('room API app', () => {
	it('routes the three reads and refuses other methods before opening a room', async () => {
		const rooms = namespace();
		const token = encodeApiToken(new Uint8Array(16).fill(1), roomId);
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };

		for (const path of ['/api/v1/event', '/api/v1/teams', '/api/v1/awards', '/api/v1/award-winners']) {
			const response = await roomApi.request(
				new Request(`https://judgesroom.com${path}`, { headers: { Authorization: `Bearer ${token}` } }),
				undefined,
				env
			);
			expect(response.status).toBe(200);
		}
		expect(rooms.calls).toEqual(['getEvent', 'getTeams', 'getAwards', 'getAwardWinners']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(new Request('https://judgesroom.com/api/v1/event', { method: 'POST' }), undefined, env);
		expect(rejected.status).toBe(405);
		expect(await rejected.text()).toBe('Method not allowed');
		expect(rooms.calls).toEqual([]);
	});

	it('routes event and team-group writes and refuses a method the path does not use', async () => {
		const rooms = namespace();
		const token = encodeApiToken(new Uint8Array(16).fill(1), roomId);
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };

		const patched = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/event', {
				method: 'PATCH',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ eventName: 'Updated Event' })
			}),
			undefined,
			env
		);
		const assigned = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/teams/groups', {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify([{ teamNumber: '123A', group: 'A' }])
			}),
			undefined,
			env
		);
		expect(patched.status).toBe(200);
		expect(assigned.status).toBe(200);
		expect(rooms.calls).toEqual(['patchEvent', 'assignTeamGroups']);

		rooms.calls.length = 0;
		const rejectedPut = await roomApi.request(new Request('https://judgesroom.com/api/v1/event', { method: 'PUT' }), undefined, env);
		const rejectedGet = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/teams/groups', { method: 'GET' }),
			undefined,
			env
		);
		expect(rejectedPut.status).toBe(405);
		expect(rejectedGet.status).toBe(405);
		expect(rooms.calls).toEqual([]);
	});

	it('routes judge reads and writes and refuses a method the path does not use', async () => {
		const rooms = namespace();
		const token = encodeApiToken(new Uint8Array(16).fill(1), roomId);
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };
		const judge = {
			id: '11111111-1111-4111-8111-111111111111',
			name: 'Alex Chen',
			groupId: '22222222-2222-4222-8222-222222222222'
		};

		const list = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judges', { headers: { Authorization: `Bearer ${token}` } }),
			undefined,
			env
		);
		const created = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judges', {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify(judge)
			}),
			undefined,
			env
		);
		const removed = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judges', {
				method: 'DELETE',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ judgeId: judge.id })
			}),
			undefined,
			env
		);
		const replaced = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judges', {
				method: 'PUT',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify([judge])
			}),
			undefined,
			env
		);
		expect(list.status).toBe(200);
		expect(created.status).toBe(200);
		expect(removed.status).toBe(204);
		expect(replaced.status).toBe(200);
		expect(rooms.calls).toEqual(['getJudges', 'updateJudge', 'removeJudge', 'replaceJudges']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(new Request('https://judgesroom.com/api/v1/judges', { method: 'PATCH' }), undefined, env);
		expect(rejected.status).toBe(405);
		expect(rooms.calls).toEqual([]);
	});

	it('routes judge group reads and writes and refuses a method the path does not use', async () => {
		const rooms = namespace();
		const token = encodeApiToken(new Uint8Array(16).fill(1), roomId);
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };
		const group = { id: '22222222-2222-4222-8222-222222222222', name: 'Group 1' };

		const list = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judge-groups', { headers: { Authorization: `Bearer ${token}` } }),
			undefined,
			env
		);
		const created = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judge-groups', {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify(group)
			}),
			undefined,
			env
		);
		const removed = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judge-groups', {
				method: 'DELETE',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ judgeGroupId: group.id })
			}),
			undefined,
			env
		);
		const reassigned = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judge-groups/assignments', {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify([{ teamId: '550e8400-e29b-41d4-a716-446655440001', toJudgeGroupId: group.id }])
			}),
			undefined,
			env
		);
		expect(list.status).toBe(200);
		expect(created.status).toBe(200);
		expect(removed.status).toBe(204);
		expect(reassigned.status).toBe(200);
		expect(rooms.calls).toEqual(['getJudgeGroups', 'updateJudgeGroup', 'removeJudgeGroup', 'reassignJudgeGroupTeams']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(new Request('https://judgesroom.com/api/v1/judge-groups', { method: 'PUT' }), undefined, env);
		const rejectedPatch = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judge-groups', { method: 'PATCH' }),
			undefined,
			env
		);
		const rejectedAssignment = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/judge-groups/assignments', { method: 'GET' }),
			undefined,
			env
		);
		expect(rejected.status).toBe(405);
		expect(rejectedPatch.status).toBe(405);
		expect(rejectedAssignment.status).toBe(405);
		expect(rooms.calls).toEqual([]);
	});

	it('routes access reads and writes and refuses a method the path does not use', async () => {
		const rooms = namespace();
		const token = encodeApiToken(new Uint8Array(16).fill(1), roomId);
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };

		const access = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/access', { headers: { Authorization: `Bearer ${token}` } }),
			undefined,
			env
		);
		const patched = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/access', {
				method: 'PATCH',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ accessControlEnabled: true })
			}),
			undefined,
			env
		);
		const rotated = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/access/rotate', {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ target: 'judge_advisor' })
			}),
			undefined,
			env
		);
		expect(access.status).toBe(200);
		expect(patched.status).toBe(200);
		expect(rotated.status).toBe(200);
		expect(rooms.calls).toEqual(['getAccess', 'patchAccess', 'rotateAccess']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(new Request('https://judgesroom.com/api/v1/access', { method: 'PUT' }), undefined, env);
		const rejectedRotate = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/access/rotate', { method: 'GET' }),
			undefined,
			env
		);
		expect(rejected.status).toBe(405);
		expect(rejectedRotate.status).toBe(405);
		expect(rooms.calls).toEqual([]);
	});

	it('publishes the OpenAPI document and the docs page without a key', async () => {
		const specResponse = await roomApi.request('https://judgesroom.com/api/v1/openapi.json');
		expect(specResponse.status).toBe(200);
		const spec = (await specResponse.json()) as {
			info: { description: string };
			tags: { name: string }[];
			paths: Record<string, { get?: { security: { bearerAuth: string[] }[] }; post?: unknown; put?: unknown; delete?: unknown }>;
			components: {
				schemas: Record<string, unknown>;
				securitySchemes: { bearerAuth: { type: string; scheme: string } };
			};
		};
		expect(spec.info.description).toBe(withRequestOrigin(ROOM_API_DESCRIPTION, 'https://judgesroom.com/api/v1/openapi.json'));
		expect(spec.info.description).toContain('https://judgesroom.com/api)');
		expect(spec.info.description).toContain('https://judgesroom.com/api/skills/initialize-judges-room.md');
		expect(spec.info.description).toContain('https://judgesroom.com/api/skills/invite-judges.md');
		expect(spec.info.description).toContain('https://judgesroom.com/api/skills/setup-vex-events-token.md');
		expect(spec.info.description).toContain('https://judgesroom.com/api/skills/award-ceremony-script.md');
		expect(spec.info.description).toContain('https://judgesroom.com/api/skills/manage-awards.md');
		expect(spec.tags.map((tag) => tag.name)).toEqual([
			'Event',
			'Teams',
			'Judges',
			'Judge groups',
			'Awards',
			'Award winners',
			'Access',
			'VEX Events',
			'API keys'
		]);
		expect(Object.keys(spec.paths)).toEqual([
			'/api/v1/event',
			'/api/v1/teams',
			'/api/v1/teams/groups',
			'/api/v1/judges',
			'/api/v1/judge-groups',
			'/api/v1/judge-groups/assignments',
			'/api/v1/awards',
			'/api/v1/award-winners',
			'/api/v1/access',
			'/api/v1/access/rotate',
			'/api/v1/rooms/{roomId}/api-keys',
			'/api/v1/robotevents/fetch',
			'/api/v1/robotevents/token'
		]);
		const issuePath = spec.paths['/api/v1/rooms/{roomId}/api-keys'] as { post?: { requestBody?: unknown } };
		expect(issuePath.post?.requestBody).toBeTruthy();
		expect(spec.paths['/api/v1/judges']).toHaveProperty('get');
		expect(spec.paths['/api/v1/judges']).toHaveProperty('post');
		expect(spec.paths['/api/v1/judges']).toHaveProperty('put');
		expect(spec.paths['/api/v1/judges']).toHaveProperty('delete');
		expect(spec.paths['/api/v1/judge-groups']).toHaveProperty('post');
		expect(spec.paths['/api/v1/judge-groups']).toHaveProperty('delete');
		expect(spec.components.schemas).toHaveProperty('Event');
		expect(spec.components.schemas).toHaveProperty('Teams');
		expect(spec.components.schemas).toHaveProperty('AwardWinners');
		expect(spec.components.schemas).toHaveProperty('Judge');
		expect(spec.components.schemas).toHaveProperty('Judges');
		expect(spec.components.schemas).toHaveProperty('JudgeGroup');
		expect(spec.components.schemas).toHaveProperty('JudgeGroups');
		expect(spec.components.securitySchemes.bearerAuth).toMatchObject({ type: 'http', scheme: 'bearer' });
		expect(spec.paths['/api/v1/event']?.get?.security).toEqual([{ bearerAuth: [] }]);
		expect(spec.paths['/api/v1/event']).toHaveProperty('patch');
		expect(spec.paths['/api/v1/teams']?.get?.security).toEqual([{ bearerAuth: [] }]);
		expect(spec.paths['/api/v1/teams/groups']).toHaveProperty('post');
		expect(spec.paths['/api/v1/awards']?.get?.security).toEqual([{ bearerAuth: [] }]);
		expect(spec.paths['/api/v1/awards']).toHaveProperty('post');
		expect(spec.paths['/api/v1/award-winners']?.get?.security).toEqual([{ bearerAuth: [] }]);
		expect(spec.paths['/api/v1/access']?.get?.security).toEqual([{ bearerAuth: [] }]);
		expect(spec.paths['/api/v1/access']).toHaveProperty('patch');
		expect(spec.paths['/api/v1/access/rotate']).toHaveProperty('post');
		expect(spec.components.schemas).toHaveProperty('Access');
		const fetchPath = spec.paths['/api/v1/robotevents/fetch'] as { post?: { security?: unknown; description?: string } };
		expect(fetchPath.post?.security).toBeUndefined();
		expect(fetchPath.post?.description).toContain('does not use a room API key');
		expect(fetchPath.post?.description).toContain('API token pools');
		const tokenPath = spec.paths['/api/v1/robotevents/token'] as {
			get?: { security?: { bearerAuth: string[] }[]; description?: string };
			put?: { security?: { bearerAuth: string[] }[]; description?: string };
		};
		expect(tokenPath.get?.security).toEqual([{ bearerAuth: [] }]);
		expect(tokenPath.get?.description).toContain('robotevents:read');
		expect(tokenPath.put?.security).toEqual([{ bearerAuth: [] }]);
		expect(tokenPath.put?.description).toContain('robotevents:write');
		expect(spec.info.description).toContain('API token pool');

		const docs = await roomApi.request('https://judgesroom.com/api/docs');
		expect(docs.status).toBe(200);
		expect(docs.headers.get('content-type')).toContain('text/html');
		const html = await docs.text();
		expect(html).toContain('/api/v1/openapi.json');
		expect(html).toContain('"darkMode": false');

		const expectedSkills = [
			{ path: '/api/skills/initialize-judges-room.md', contains: ['judge_groups:write', 'API Keys'] },
			{ path: '/api/skills/invite-judges.md', contains: ['access:read', 'GET /api/v1/access', 'POST /api/v1/access/rotate'] },
			{ path: '/api/skills/setup-vex-events-token.md', contains: ['robotevents:write', 'https://events.vex.com/api/v2/'] },
			{ path: '/api/skills/award-ceremony-script.md', contains: ['award_winners:read', 'winners_released'] },
			{ path: '/api/skills/manage-awards.md', contains: ['awards:write', 'Excellence Award', 'Design Award'] }
		];

		for (const item of expectedSkills) {
			const skill = await roomApi.request(`https://judgesroom.com${item.path}`);
			expect(skill.status).toBe(200);
			expect(skill.headers.get('content-type')).toContain('text/markdown');
			const instructions = await skill.text();
			for (const needle of item.contains) {
				expect(instructions).toContain(needle);
			}
			expect(instructions).toContain(`https://judgesroom.com${item.path}`);
			expect(instructions).not.toContain('{base}');

			const betaSkill = await roomApi.request(`https://beta.judgesroom.com${item.path}`);
			expect(betaSkill.status).toBe(200);
			const betaInstructions = await betaSkill.text();
			expect(betaInstructions).toContain('https://beta.judgesroom.com/api/v1/openapi.json');
			expect(betaInstructions).not.toContain('{base}');
		}

		const betaSpecResponse = await roomApi.request('https://beta.judgesroom.com/api/v1/openapi.json');
		const betaSpec = (await betaSpecResponse.json()) as { info: { description: string } };
		expect(betaSpec.info.description).toContain('https://beta.judgesroom.com/api)');
		expect(betaSpec.info.description).toContain('https://beta.judgesroom.com/api/skills/initialize-judges-room.md');
		expect(betaSpec.info.description).toContain('https://beta.judgesroom.com/api/skills/invite-judges.md');
	});

	it('sets the room VEX Events API Token with a bearer key and refuses other methods', async () => {
		const rooms = namespace();
		const token = encodeApiToken(new Uint8Array(16).fill(1), roomId);
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };

		const status = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/robotevents/token', {
				headers: { Authorization: `Bearer ${token}` }
			}),
			undefined,
			env
		);
		const saved = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/robotevents/token', {
				method: 'PUT',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ token: 'room-token' })
			}),
			undefined,
			env
		);
		expect(status.status).toBe(200);
		expect(await status.json()).toEqual({ configured: false });
		expect(saved.status).toBe(200);
		expect(await saved.json()).toEqual({ configured: true });
		expect(rooms.calls).toEqual(['getRobotEventsApiTokenStatus', 'setRobotEventsApiToken']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/robotevents/token', { method: 'POST' }),
			undefined,
			env
		);
		expect(rejected.status).toBe(405);
		expect(rooms.calls).toEqual([]);
	});

	it('fetches VEX Events without a room API key', async () => {
		const rooms = namespace();
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };
		const roomId = 'Ab3-_xY9QRstuvW012';
		const response = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/robotevents/fetch', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ authMethod: 'room', roomId, eventId: 58288, divisionId: 1, resources: ['teams'] })
			}),
			undefined,
			env
		);
		expect(response.status).toBe(401);
		await expect(response.json()).resolves.toEqual({ error: 'unauthorized' });
		expect(rooms.calls).toEqual([`name:${roomId}`, 'isAuthenticated']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/robotevents/fetch', { method: 'GET' }),
			undefined,
			env
		);
		expect(rejected.status).toBe(405);
		expect(rooms.calls).toEqual([]);
	});

	it('opens a room by join-link id and rejects a room id before opening one', async () => {
		const rooms = namespace();
		const env = { WEBSOCKET_HIBERNATION_SERVER: rooms };
		const roomId = 'abcdefghijklmnopqr';
		const created = await roomApi.request(
			new Request(`https://judgesroom.com/api/v1/rooms/${roomId}/api-keys`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: 'Roster setup', scopes: ['event:read'] })
			}),
			undefined,
			env
		);
		expect(created.status).toBe(200);
		expect(rooms.calls).toEqual([`name:${roomId}`, 'createApiKeyFromJoin']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(
			new Request('https://judgesroom.com/api/v1/rooms/not-a-room/api-keys', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: 'Roster setup', scopes: ['event:read'] })
			}),
			undefined,
			env
		);
		expect(rejected.status).toBe(400);
		expect(await rejected.json()).toEqual({ error: 'invalid_request' });
		expect(rooms.calls).toEqual([]);

		const invalidBody = await roomApi.request(
			new Request(`https://judgesroom.com/api/v1/rooms/${roomId}/api-keys`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: '', scopes: [] })
			}),
			undefined,
			env
		);
		expect(invalidBody.status).toBe(400);
		expect(await invalidBody.json()).toEqual({ error: 'invalid_request' });
		expect(rooms.calls).toEqual([]);
	});
});
