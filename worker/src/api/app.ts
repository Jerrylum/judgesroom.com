import { Scalar } from '@scalar/hono-api-reference';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { AwardWinnersResponseSchema, EventResponseSchema, TeamsResponseSchema } from '@judgesroom.com/protocol/src/room-api';
import { handleRoomApiRequest, type RoomApiNamespace } from '../room-api';
import { ROOM_API_DESCRIPTION } from './description';

export type RoomApiStub = {
	getEventForApi(keyIdHex: string): Promise<Response>;
	getTeamsForApi(keyIdHex: string): Promise<Response>;
	getAwardWinnersForApi(keyIdHex: string): Promise<Response>;
};

type RoomApiEnv = {
	Bindings: {
		WEBSOCKET_HIBERNATION_SERVER: RoomApiNamespace<RoomApiStub>;
	};
};

const text = (description: string, body: string) => ({
	description,
	content: { 'text/plain': { schema: z.literal(body) } }
});

const errorResponses = {
	401: text('The key is missing, invalid, revoked, or missing the required scope; or the room no longer exists.', 'Unauthorized'),
	405: text('This endpoint only accepts GET.', 'Method not allowed'),
	429: text('The room has exceeded 500 API reads in the current 60-second window. Back off before retrying.', 'Too Many Requests')
};

const eventRoute = createRoute({
	method: 'get',
	path: '/api/v1/event',
	operationId: 'getEvent',
	tags: ['Event'],
	security: [{ bearerAuth: [] }],
	summary: 'Get event information',
	description: 'Returns the public identity and current judging state of the event. Requires the `event:read` scope.',
	responses: {
		200: {
			description: 'Event information.',
			content: {
				'application/json': {
					schema: EventResponseSchema,
					example: {
						eventName: 'Example Robotics Tournament',
						program: 'VIQRC',
						division: 1,
						eventGradeLevel: 'MS Only',
						judgingMethod: 'assigned',
						judgingStep: 'award_deliberations',
						robotEventsSku: 'RE-VIQRC-26-1234',
						robotEventsEventId: 1234
					}
				}
			}
		},
		...errorResponses
	}
});

const teamsRoute = createRoute({
	method: 'get',
	path: '/api/v1/teams',
	operationId: 'getTeams',
	tags: ['Teams'],
	security: [{ bearerAuth: [] }],
	summary: 'List teams',
	description:
		'Returns the public team directory in team-number order. Requires the `teams:read` scope. Internal ids and notebook information are not exposed.',
	responses: {
		200: {
			description: 'Public team directory.',
			content: {
				'application/json': {
					schema: TeamsResponseSchema,
					example: {
						teams: [
							{
								number: '123A',
								name: 'Example Eagles',
								shortName: 'Eagles',
								school: 'Example Middle School',
								city: 'Dallas',
								state: 'Texas',
								country: 'United States',
								grade: 'Middle School',
								group: 'Group A',
								absent: false
							}
						]
					}
				}
			}
		},
		...errorResponses
	}
});

const awardWinnersRoute = createRoute({
	method: 'get',
	path: '/api/v1/award-winners',
	operationId: 'getAwardWinners',
	tags: ['Award winners'],
	security: [{ bearerAuth: [] }],
	summary: 'List published award winners',
	description:
		'Returns the current award winners in room display order. Requires the `award_winners:read` scope. `awards` is empty until a Judge Advisor publishes the winners, and becomes empty again if they are unpublished.',
	responses: {
		200: {
			description: 'Current publication state and award winners.',
			content: {
				'application/json': {
					schema: AwardWinnersResponseSchema,
					example: {
						eventName: 'Example Robotics Tournament',
						division: 1,
						judgingStep: 'winners_released',
						awards: [
							{
								name: 'Excellence Award',
								type: 'performance',
								winners: [
									{
										number: '123A',
										name: 'Example Eagles',
										school: 'Example Middle School',
										city: 'Dallas',
										grade: 'Middle School'
									}
								]
							}
						]
					}
				}
			}
		},
		...errorResponses
	}
});

export const roomApi = new OpenAPIHono<RoomApiEnv>();

roomApi.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
	type: 'http',
	scheme: 'bearer',
	bearerFormat: 'jr',
	description: 'Room API key created by a Judge Advisor. Send Authorization: Bearer jr_...'
});

function mountRead(route: { path: string }, invoke: (stub: RoomApiStub, keyIdHex: string) => Promise<Response>): void {
	// The Durable Object already built the status and body. Return that response as-is.
	// Hono's typed handler wants to rebuild it from the route schema.
	roomApi.openapi(
		route as never,
		((c: Context<RoomApiEnv>) => handleRoomApiRequest(c.req.raw, c.env.WEBSOCKET_HIBERNATION_SERVER, invoke)) as never
	);
	// GET is handled above. This covers OPTIONS and every other method on the same path.
	roomApi.all(route.path, (c) => handleRoomApiRequest(c.req.raw, c.env.WEBSOCKET_HIBERNATION_SERVER, invoke));
}

mountRead(eventRoute, (stub, keyIdHex) => stub.getEventForApi(keyIdHex));
mountRead(teamsRoute, (stub, keyIdHex) => stub.getTeamsForApi(keyIdHex));
mountRead(awardWinnersRoute, (stub, keyIdHex) => stub.getAwardWinnersForApi(keyIdHex));

roomApi.doc('/api/v1/openapi.json', {
	openapi: '3.0.0',
	info: {
		title: "Judges' Room API",
		version: 'v1',
		description: ROOM_API_DESCRIPTION,
		contact: {
			name: "Judges' Room",
			url: 'https://judgesroom.com'
		}
	},
	servers: [{ url: '/', description: 'The same host serving this API reference' }],
	tags: [
		{ name: 'Event', description: 'Event identity and judging state.' },
		{ name: 'Teams', description: 'Public team directory.' },
		{ name: 'Award winners', description: 'Award results controlled by the Judge Advisor publication state.' }
	]
});

roomApi.get(
	'/api/docs',
	Scalar({
		url: '/api/v1/openapi.json',
		pageTitle: "Judges' Room API",
		darkMode: false
	})
);
