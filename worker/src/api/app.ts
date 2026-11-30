import { Scalar } from '@scalar/hono-api-reference';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import {
	ApiJudgeSchema,
	AwardWinnersResponseSchema,
	EventResponseSchema,
	JudgeApiErrorSchema,
	JudgeListSchema,
	JudgesResponseSchema,
	RemoveJudgeRequestSchema,
	TeamsResponseSchema
} from '@judgesroom.com/protocol/src/room-api';
import {
	handleRoomApiRequest,
	JUDGE_CORS_METHODS,
	READ_CORS_METHODS,
	rejectRoomApiMethod,
	withApiCors,
	type RoomApiNamespace
} from './room-api';
import type { RoomApiStub } from './dispatch';
import { ROOM_API_DESCRIPTION } from './description';

export type { RoomApiCall, RoomApiStub } from './dispatch';

type RoomApiEnv = {
	Bindings: {
		WEBSOCKET_HIBERNATION_SERVER: RoomApiNamespace<RoomApiStub>;
	};
};

const text = (description: string, body: string) => ({
	description,
	content: { 'text/plain': { schema: z.literal(body) } }
});

function errorResponses(method: string, limit: string) {
	return {
		401: text('The key is missing, invalid, revoked, or missing the required scope; or the room no longer exists.', 'Unauthorized'),
		405: text(`This endpoint only accepts ${method}.`, 'Method not allowed'),
		429: text(limit, 'Too Many Requests')
	};
}

const readLimit = 'The room has exceeded 500 API reads in the current 60-second window. Back off before retrying.';
const writeLimit = 'The room has exceeded 500 API writes in the current 60-second window. Back off before retrying.';
const readErrors = errorResponses('GET', readLimit);
const judgeWriteError = {
	description: 'The body is invalid, the judge group does not exist, or the room already has 100 judges.',
	content: {
		'application/json': {
			schema: JudgeApiErrorSchema,
			example: { error: 'unknown_judge_group' }
		}
	}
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
		...readErrors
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
		...readErrors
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
		...readErrors
	}
});

const judgeExample = {
	id: '11111111-1111-4111-8111-111111111111',
	name: 'Alex Chen',
	groupId: '22222222-2222-4222-8222-222222222222'
};

const judgesRoute = createRoute({
	method: 'get',
	path: '/api/v1/judges',
	operationId: 'getJudges',
	tags: ['Judges'],
	security: [{ bearerAuth: [] }],
	summary: 'List judges',
	description: 'Returns every judge in the room. Requires the `judges:read` scope. Access tokens are not included.',
	responses: {
		200: {
			description: 'Judge roster.',
			content: {
				'application/json': {
					schema: JudgesResponseSchema,
					example: { judges: [judgeExample] }
				}
			}
		},
		...readErrors
	}
});

const updateJudgeRoute = createRoute({
	method: 'post',
	path: '/api/v1/judges',
	operationId: 'updateJudge',
	tags: ['Judges'],
	security: [{ bearerAuth: [] }],
	summary: 'Create or update a judge',
	description:
		'Creates a judge or updates the name and group of an existing judge. Requires the `judges:write` scope. A new id counts toward the room limit of 100 judges. An existing id keeps its access token. The token is never returned.',
	request: {
		body: {
			required: true,
			content: { 'application/json': { schema: ApiJudgeSchema, example: judgeExample } }
		}
	},
	responses: {
		200: {
			description: 'The judge that was saved.',
			content: { 'application/json': { schema: ApiJudgeSchema, example: judgeExample } }
		},
		400: judgeWriteError,
		...errorResponses('POST', writeLimit)
	}
});

const removeJudgeRoute = createRoute({
	method: 'delete',
	path: '/api/v1/judges',
	operationId: 'removeJudge',
	tags: ['Judges'],
	security: [{ bearerAuth: [] }],
	summary: 'Remove a judge',
	description:
		'Removes one judge and disconnects devices signed in as that judge. Requires the `judges:write` scope. Rubrics scored by the judge are deleted with the judge. Removing an unknown id still succeeds.',
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: RemoveJudgeRequestSchema,
					example: { judgeId: judgeExample.id }
				}
			}
		}
	},
	responses: {
		204: { description: 'The judge was removed, or was already absent.' },
		400: judgeWriteError,
		...errorResponses('DELETE', writeLimit)
	}
});

const replaceJudgesRoute = createRoute({
	method: 'put',
	path: '/api/v1/judges',
	operationId: 'updateAllJudges',
	tags: ['Judges'],
	security: [{ bearerAuth: [] }],
	summary: 'Replace the judge roster',
	description:
		'Replaces the whole roster. Requires the `judges:write` scope. Judges omitted from the list are removed and disconnected. Rubrics scored by the judge are deleted with the judge. The list cannot contain more than 100 judges.',
	request: {
		body: {
			required: true,
			content: { 'application/json': { schema: JudgeListSchema, example: [judgeExample] } }
		}
	},
	responses: {
		200: {
			description: 'The roster after the replacement.',
			content: {
				'application/json': {
					schema: JudgesResponseSchema,
					example: { judges: [judgeExample] }
				}
			}
		},
		400: judgeWriteError,
		...errorResponses('PUT', writeLimit)
	}
});

export const roomApi = new OpenAPIHono<RoomApiEnv>();

roomApi.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
	type: 'http',
	scheme: 'bearer',
	bearerFormat: 'jr',
	description: 'Room API key created by a Judge Advisor. Send Authorization: Bearer jr_...'
});

function mount(
	route: { method: string; path: string },
	invoke: (stub: RoomApiStub, keyIdHex: string) => Promise<Response>,
	corsMethods = READ_CORS_METHODS
): void {
	// The Durable Object already built the status and body. Return that response as-is.
	// Hono's typed handler wants to rebuild it from the route schema.
	roomApi.openapi(
		route as never,
		((c: Context<RoomApiEnv>) =>
			handleRoomApiRequest(c.req.raw, c.env.WEBSOCKET_HIBERNATION_SERVER, invoke, {
				method: route.method.toUpperCase(),
				corsMethods
			})) as never
	);
}

function mountJson(
	route: { method: string; path: string },
	invoke: (stub: RoomApiStub, keyIdHex: string, body: unknown) => Promise<Response>
): void {
	// OpenAPI validation reads the body before the handler. Use the parsed value, and keep our error shape.
	roomApi.openapi(
		route as never,
		((c: Context<RoomApiEnv>) =>
			handleRoomApiRequest(
				c.req.raw,
				c.env.WEBSOCKET_HIBERNATION_SERVER,
				(stub, keyIdHex) => invoke(stub, keyIdHex, (c.req as { valid: (target: 'json') => unknown }).valid('json')),
				{ method: route.method.toUpperCase(), corsMethods: JUDGE_CORS_METHODS }
			)) as never,
		((_result: { success: boolean }, c: Context<RoomApiEnv>) => {
			if (!_result.success) {
				return withApiCors(c.req.raw, Response.json({ error: 'invalid_request' }, { status: 400 }), JUDGE_CORS_METHODS);
			}
		}) as never
	);
}

mount(eventRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getEvent', keyIdHex }));
roomApi.all(eventRoute.path, (c) => rejectRoomApiMethod(c.req.raw, READ_CORS_METHODS));
mount(teamsRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getTeams', keyIdHex }));
roomApi.all(teamsRoute.path, (c) => rejectRoomApiMethod(c.req.raw, READ_CORS_METHODS));

mount(judgesRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getJudges', keyIdHex }), JUDGE_CORS_METHODS);
mountJson(updateJudgeRoute, (stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'updateJudge', keyIdHex, body }));
mountJson(removeJudgeRoute, (stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'removeJudge', keyIdHex, body }));
mountJson(replaceJudgesRoute, (stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'replaceJudges', keyIdHex, body }));
roomApi.all('/api/v1/judges', (c) => rejectRoomApiMethod(c.req.raw, JUDGE_CORS_METHODS));

mount(awardWinnersRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getAwardWinners', keyIdHex }));
roomApi.all(awardWinnersRoute.path, (c) => rejectRoomApiMethod(c.req.raw, READ_CORS_METHODS));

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
		{ name: 'Judges', description: 'Judge roster. Reading and managing judges are separate scopes.' },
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
