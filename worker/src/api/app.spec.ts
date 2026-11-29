import { describe, expect, it } from 'vitest';
import { encodeApiToken } from '../api-token';
import type { RoomApiNamespace } from '../room-api';
import { roomApi, type RoomApiStub } from './app';
import { ROOM_API_DESCRIPTION } from './description';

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
		get() {
			const stub: RoomApiStub = {
				getEventForApi: async () => {
					calls.push('event');
					return Response.json({ eventName: 'Room' });
				},
				getTeamsForApi: async () => {
					calls.push('teams');
					return Response.json({ teams: [] });
				},
				getAwardWinnersForApi: async () => {
					calls.push('award-winners');
					return Response.json({ awards: [] });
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

		for (const path of ['/api/v1/event', '/api/v1/teams', '/api/v1/award-winners']) {
			const response = await roomApi.request(
				new Request(`https://judgesroom.com${path}`, { headers: { Authorization: `Bearer ${token}` } }),
				undefined,
				env
			);
			expect(response.status).toBe(200);
		}
		expect(rooms.calls).toEqual(['event', 'teams', 'award-winners']);

		rooms.calls.length = 0;
		const rejected = await roomApi.request(new Request('https://judgesroom.com/api/v1/event', { method: 'POST' }), undefined, env);
		expect(rejected.status).toBe(405);
		expect(await rejected.text()).toBe('Method not allowed');
		expect(rooms.calls).toEqual([]);
	});

	it('publishes the OpenAPI document and the docs page without a key', async () => {
		const specResponse = await roomApi.request('https://judgesroom.com/api/v1/openapi.json');
		expect(specResponse.status).toBe(200);
		const spec = (await specResponse.json()) as {
			info: { description: string };
			paths: Record<string, { get: { security: { bearerAuth: string[] }[] } }>;
			components: {
				schemas: Record<string, unknown>;
				securitySchemes: { bearerAuth: { type: string; scheme: string } };
			};
		};
		expect(spec.info.description).toBe(ROOM_API_DESCRIPTION);
		expect(spec.paths).toHaveProperty('/api/v1/event');
		expect(spec.paths).toHaveProperty('/api/v1/teams');
		expect(spec.paths).toHaveProperty('/api/v1/award-winners');
		expect(spec.components.schemas).toHaveProperty('Event');
		expect(spec.components.schemas).toHaveProperty('Teams');
		expect(spec.components.schemas).toHaveProperty('AwardWinners');
		expect(spec.components.securitySchemes.bearerAuth).toMatchObject({ type: 'http', scheme: 'bearer' });
		expect(spec.paths['/api/v1/event'].get.security).toEqual([{ bearerAuth: [] }]);
		expect(spec.paths['/api/v1/teams'].get.security).toEqual([{ bearerAuth: [] }]);
		expect(spec.paths['/api/v1/award-winners'].get.security).toEqual([{ bearerAuth: [] }]);

		const docs = await roomApi.request('https://judgesroom.com/api/docs');
		expect(docs.status).toBe(200);
		expect(docs.headers.get('content-type')).toContain('text/html');
		const html = await docs.text();
		expect(html).toContain('/api/v1/openapi.json');
		expect(html).toContain('"darkMode": false');
	});
});
