import { Scalar } from '@scalar/hono-api-reference';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import {
	AddJudgeGroupRequestSchema,
	ApiJudgeGroupSchema,
	ApiJudgeSchema,
	AwardWinnersResponseSchema,
	EventResponseSchema,
	JudgeApiErrorSchema,
	JudgeGroupApiErrorSchema,
	JudgeGroupsResponseSchema,
	JudgeListSchema,
	JudgesResponseSchema,
	ReassignJudgeGroupTeamsRequestSchema,
	RemoveJudgeGroupRequestSchema,
	RemoveJudgeRequestSchema,
	IssueApiKeyErrorSchema,
	IssueApiKeyRequestSchema,
	IssuedApiKeySchema,
	TeamsResponseSchema
} from '@judgesroom.com/protocol/src/room-api';
import {
	handleRoomApiRequest,
	JUDGE_CORS_METHODS,
	JUDGE_GROUP_ASSIGNMENT_CORS_METHODS,
	handleIssueApiKeyRequest,
	ISSUE_API_KEY_CORS_METHODS,
	JUDGE_GROUP_CORS_METHODS,
	READ_CORS_METHODS,
	rejectRoomApiMethod,
	withApiCors,
	type RoomApiNamespace
} from './room-api';
import type { RoomApiStub } from './dispatch';
import initializeJudgesRoomSkill from '../../../docs/skills/initialize-judges-room.md';
import { ROOM_API_DESCRIPTION, withRequestOrigin } from './description';
import { handleRobotEventsFetch, ROBOT_EVENTS_FETCH_CORS_METHODS, type RobotEventsFetchStub } from './robotevents-fetch';
import { RobotEventsFetchRequestSchema } from '@judgesroom.com/protocol/src/robotevents-fetch';
import {
	RobotEventsMatchSchema,
	RobotEventsRankingSchema,
	RobotEventsSkillsSchema,
	RobotEventsTeamSchema
} from '@judgesroom.com/protocol/src/robotevents-cache';

export type { RoomApiCall, RoomApiStub } from './dispatch';

type RoomApiEnv = {
	Bindings: {
		WEBSOCKET_HIBERNATION_SERVER: RoomApiNamespace<RoomApiStub & RobotEventsFetchStub>;
		/** Blank means this process accepts authMethod `room` and rejects `seal`. */
		ROOM_API_TOKEN_SEAL_KEY?: string;
		/** Comma-separated private VEX Events API Tokens. A room without BYOT uses one of them. Blank tells the client to fetch itself. */
		PRIVATE_ROBOTEVENTS_TOKENS?: string;
		/** 300 per minute for the whole pool, one count per upstream page. */
		ROBOTEVENTS_LIMITER: RateLimit;
		/** 50 per minute for one room, one count per upstream page. Applies with BYOT and without it. */
		ROBOTEVENTS_ROOM_LIMITER: RateLimit;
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

const judgeGroupWriteError = {
	description:
		"The body is invalid, the team or judge group does not exist, the group id is already used, this is the room's last judge group, or the room already has 20 judge groups.",
	content: {
		'application/json': {
			schema: JudgeGroupApiErrorSchema,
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
	description:
		'Returns the public identity, current judging state, and notebook submission method of the event. Requires the `event:read` scope. Uses 2 reads.',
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
						notebookSubmissionMethod: 'digital',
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
		'Returns the public team directory in team-number order. Requires the `teams:read` scope. Internal ids and notebook information are not exposed. Uses 2 reads.',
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
		'Returns the current award winners in room display order. Requires the `award_winners:read` scope. `awards` is empty until a Judge Advisor publishes the winners, and becomes empty again if they are unpublished. Uses 2 reads.',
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
	description: 'Returns every judge in the room. Requires the `judges:read` scope. Access tokens are not included. Uses 2 reads.',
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
		'Creates a judge or updates the name and group of an existing judge. Requires the `judges:write` scope. A new id counts toward the room limit of 100 judges. An existing id keeps its access token. The token is never returned. Uses 2 writes.',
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
		'Removes one judge and disconnects devices signed in as that judge. Requires the `judges:write` scope. Rubrics scored by the judge are deleted with the judge. Removing an unknown id still succeeds. Uses 4 writes.',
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
		'Replaces the whole roster. Requires the `judges:write` scope. Judges omitted from the list are removed and disconnected. Rubrics scored by the judge are deleted with the judge. The list cannot contain more than 100 judges. Uses 1 write before the body is checked, then 2 writes for each judge after the body is accepted.',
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

const judgeGroupExample = {
	id: '22222222-2222-4222-8222-222222222222',
	name: 'Group 1',
	assignedTeams: [{ id: '550e8400-e29b-41d4-a716-446655440001', number: '123A' }],
	judges: [judgeExample]
};

const judgeGroupsRoute = createRoute({
	method: 'get',
	path: '/api/v1/judge-groups',
	operationId: 'getJudgeGroups',
	tags: ['Judge groups'],
	security: [{ bearerAuth: [] }],
	summary: 'List judge groups',
	description:
		'Returns every judge group, the judges in each group, and the teams assigned to them. Requires the `judge_groups:read` scope. Access tokens are not included. `unassignedTeams` lists teams that are not in a group. Uses 2 reads.',
	responses: {
		200: {
			description: 'Judge groups and unassigned teams.',
			content: {
				'application/json': {
					schema: JudgeGroupsResponseSchema,
					example: {
						judgeGroups: [judgeGroupExample],
						unassignedTeams: [{ id: '550e8400-e29b-41d4-a716-446655440002', number: '456B' }]
					}
				}
			}
		},
		...readErrors
	}
});

const addJudgeGroupRoute = createRoute({
	method: 'post',
	path: '/api/v1/judge-groups',
	operationId: 'addJudgeGroup',
	tags: ['Judge groups'],
	security: [{ bearerAuth: [] }],
	summary: 'Add a judge group',
	description:
		'Creates an empty judge group. Requires the `judge_groups:write` scope. An id that already exists is rejected. A room holds at most 20 judge groups. This call does not rename a group or assign teams. Uses 2 writes.',
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: AddJudgeGroupRequestSchema,
					example: { id: judgeGroupExample.id, name: judgeGroupExample.name }
				}
			}
		}
	},
	responses: {
		200: {
			description: 'The judge group that was created.',
			content: { 'application/json': { schema: ApiJudgeGroupSchema, example: { ...judgeGroupExample, assignedTeams: [], judges: [] } } }
		},
		400: judgeGroupWriteError,
		...errorResponses('POST', writeLimit)
	}
});

const removeJudgeGroupRoute = createRoute({
	method: 'delete',
	path: '/api/v1/judge-groups',
	operationId: 'removeJudgeGroup',
	tags: ['Judge groups'],
	security: [{ bearerAuth: [] }],
	summary: 'Remove a judge group',
	description:
		'Removes one judge group. Requires the `judge_groups:write` scope. Judges in the group are removed and disconnected. Rubrics scored by those judges are deleted with the judge. Teams assigned to the group become unassigned. Rankings and final nominations stored for that group are deleted with it. The room must keep at least one judge group. Removing an unknown id still succeeds. Uses 4 writes.',
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: RemoveJudgeGroupRequestSchema,
					example: { judgeGroupId: judgeGroupExample.id }
				}
			}
		}
	},
	responses: {
		204: { description: 'The judge group was removed, or was already absent.' },
		400: judgeGroupWriteError,
		...errorResponses('DELETE', writeLimit)
	}
});

const reassignJudgeGroupTeamsRoute = createRoute({
	method: 'post',
	path: '/api/v1/judge-groups/assignments',
	operationId: 'reassignJudgeGroupTeams',
	tags: ['Judge groups'],
	security: [{ bearerAuth: [] }],
	summary: 'Reassign teams to judge groups',
	description:
		'Reassigns one or many teams to judge groups that already exist. Requires the `judge_groups:write` scope. Each team may move to a different group. A team id must come from this judge-groups response. Reviewed teams, award rankings, and final nominations stay with the previous group. Uses 1 write before the body is checked, then 4 writes for each team after the body is accepted.',
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: ReassignJudgeGroupTeamsRequestSchema,
					example: [{ teamId: '550e8400-e29b-41d4-a716-446655440001', toJudgeGroupId: judgeGroupExample.id }]
				}
			}
		}
	},
	responses: {
		200: {
			description: 'Judge groups after the teams were reassigned.',
			content: {
				'application/json': {
					schema: JudgeGroupsResponseSchema,
					example: { judgeGroups: [judgeGroupExample], unassignedTeams: [] }
				}
			}
		},
		400: judgeGroupWriteError,
		...errorResponses('POST', writeLimit)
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
		((c: Context<RoomApiEnv>) => handleRoomApiRequest(c.req.raw, c.env.WEBSOCKET_HIBERNATION_SERVER, invoke, corsMethods)) as never
	);
}

function mountJson(
	route: { method: string; path: string },
	invoke: (stub: RoomApiStub, keyIdHex: string, body: unknown) => Promise<Response>,
	corsMethods = JUDGE_CORS_METHODS
): void {
	// OpenAPI validation reads the body before the handler. Use the parsed value, and keep our error shape.
	roomApi.openapi(
		route as never,
		((c: Context<RoomApiEnv>) =>
			handleRoomApiRequest(
				c.req.raw,
				c.env.WEBSOCKET_HIBERNATION_SERVER,
				(stub, keyIdHex) => invoke(stub, keyIdHex, (c.req as { valid: (target: 'json') => unknown }).valid('json')),
				corsMethods
			)) as never,
		((_result: { success: boolean }, c: Context<RoomApiEnv>) => {
			if (!_result.success) {
				return withApiCors(c.req.raw, Response.json({ error: 'invalid_request' }, { status: 400 }), corsMethods);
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

mount(judgeGroupsRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getJudgeGroups', keyIdHex }), JUDGE_GROUP_CORS_METHODS);
mountJson(
	addJudgeGroupRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'addJudgeGroup', keyIdHex, body }),
	JUDGE_GROUP_CORS_METHODS
);
mountJson(
	removeJudgeGroupRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'removeJudgeGroup', keyIdHex, body }),
	JUDGE_GROUP_CORS_METHODS
);
roomApi.all('/api/v1/judge-groups', (c) => rejectRoomApiMethod(c.req.raw, JUDGE_GROUP_CORS_METHODS));
mountJson(
	reassignJudgeGroupTeamsRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'reassignJudgeGroupTeams', keyIdHex, body }),
	JUDGE_GROUP_ASSIGNMENT_CORS_METHODS
);
roomApi.all('/api/v1/judge-groups/assignments', (c) => rejectRoomApiMethod(c.req.raw, JUDGE_GROUP_ASSIGNMENT_CORS_METHODS));

mount(awardWinnersRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getAwardWinners', keyIdHex }));
roomApi.all(awardWinnersRoute.path, (c) => rejectRoomApiMethod(c.req.raw, READ_CORS_METHODS));

const issueApiKeyRoute = createRoute({
	method: 'post',
	path: '/api/v1/rooms/{roomId}/api-keys',
	operationId: 'createApiKeyFromJoin',
	tags: ['API keys'],
	summary: 'Create an API key from a join link',
	description:
		'Creates one API key for the room in the path. Include `auth` from the join link when access control is on. A judge token is rejected. When access control is off, `auth` is ignored. The response token is shown once. A room holds at most 10 keys. A body that fails validation is not charged. An accepted body uses 2 writes before auth and the key limit are checked. This call does not use a room API key.',
	request: {
		params: z.object({
			roomId: z.string().meta({ description: 'Room id from the join link query, `roomId`.' })
		}),
		body: {
			required: true,
			content: {
				'application/json': {
					schema: IssueApiKeyRequestSchema,
					example: {
						name: 'Roster setup',
						scopes: ['event:read', 'teams:read', 'judges:read', 'judges:write', 'judge_groups:read', 'judge_groups:write']
					}
				}
			}
		}
	},
	responses: {
		200: {
			description: 'The new key. Copy `token` now. It is not shown again.',
			content: {
				'application/json': {
					schema: IssuedApiKeySchema
				}
			}
		},
		400: {
			description: 'The room id or body is invalid, or the room already has 10 API keys.',
			content: {
				'application/json': {
					schema: IssueApiKeyErrorSchema,
					example: { error: 'too_many_api_keys' }
				}
			}
		},
		401: text('The room does not exist, or access control is on and auth is not the Judge Advisor token.', 'Unauthorized'),
		405: text('This endpoint only accepts POST.', 'Method not allowed'),
		429: text(writeLimit, 'Too Many Requests')
	}
});

roomApi.openapi(
	issueApiKeyRoute,
	((c: Context<RoomApiEnv>) =>
		handleIssueApiKeyRequest(
			c.req.raw,
			c.env.WEBSOCKET_HIBERNATION_SERVER,
			c.req.param('roomId') ?? '',
			(c.req as { valid: (target: 'json') => unknown }).valid('json')
		)) as never,
	((_result: { success: boolean }, c: Context<RoomApiEnv>) => {
		if (!_result.success) {
			return withApiCors(c.req.raw, Response.json({ error: 'invalid_request' }, { status: 400 }), ISSUE_API_KEY_CORS_METHODS);
		}
	}) as never
);
roomApi.all(issueApiKeyRoute.path, (c) => rejectRoomApiMethod(c.req.raw, ISSUE_API_KEY_CORS_METHODS));

const robotEventsFetchError = z
	.object({
		error: z.enum([
			'invalid_request',
			'seal_required',
			'room_required',
			'invalid_seal',
			'seal_key_invalid',
			'unauthorized',
			'use_client_pool',
			'rate_limited',
			'upstream_failed'
		]),
		useClientPool: z.literal(true).optional()
	})
	.meta({ ref: 'RobotEventsFetchError' });

const robotEventsFetchRoute = createRoute({
	method: 'post',
	path: '/api/v1/robotevents/fetch',
	operationId: 'fetchRobotEvents',
	tags: ['VEX Events'],
	summary: 'Fetch VEX Events resources',
	description: [
		'Fetches one or more public VEX Events resources (`teams`, `rankings`, `skills`, `matches`) for an event and division. This endpoint does not use a room API key.',
		'**Authentication** — the server accepts one mode depending on whether a seal key is configured:',
		'- `authMethod: "seal"` (deployments with a seal key): send `sealToken`. The server decrypts and verifies the seal directly without contacting the room.',
		'- `authMethod: "room"` (self-hosted or local deployments without a seal key): send `roomId`, plus `authToken` (a judge or Judge Advisor token) when room access control is enabled. When access control is off, `authToken` is ignored. An unknown room returns `401`.',
		'**Token selection & rate limits:**',
		"- **BYOT (Bring Your Own Token):** if the room has its own VEX Events API Token, the server uses it directly. Requests still count toward the room's limit of 50 upstream pages per minute.",
		'- **Server private token pool:** if the room has no token of its own, the server picks one token from its private pool consistently based on the room ID. Each upstream page counts toward both the room limit (50 pages/min) and the shared pool limit (300 pages/min across the pool).',
		'- **Client fallback:** if the room has no token and the server has no private pool configured, the endpoint returns `409` (`use_client_pool`) so the browser can fetch directly.',
		'The requested `eventId` and `divisionId` do not need to match what is currently saved in the room.'
	].join('\n\n'),
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: RobotEventsFetchRequestSchema
				}
			}
		}
	},
	responses: {
		400: {
			description: 'The request body is missing required fields or contains invalid values.',
			content: { 'application/json': { schema: robotEventsFetchError, example: { error: 'invalid_request' } } }
		},
		401: {
			description:
				'Authentication failed: the seal is invalid or expired, the room does not exist, or access control is enabled and `authToken` is missing or invalid.',
			content: { 'application/json': { schema: robotEventsFetchError, example: { error: 'invalid_seal' } } }
		},
		200: {
			description: 'The requested VEX Events resources. Only the resources named in the request are included in the response.',
			content: {
				'application/json': {
					schema: z.object({
						teams: z.array(RobotEventsTeamSchema).optional(),
						rankings: z.array(RobotEventsRankingSchema).optional(),
						skills: z.array(RobotEventsSkillsSchema).optional(),
						matches: z.array(RobotEventsMatchSchema).optional()
					}),
					example: { teams: [{ number: '1A', grade: 'Middle School' }] }
				}
			}
		},
		409: {
			description:
				'Wrong `authMethod` for this server (`seal_required` or `room_required`), or no VEX Events API Token is available on the room or server (`use_client_pool`, telling the client to fetch directly).',
			content: { 'application/json': { schema: robotEventsFetchError, example: { error: 'seal_required' } } }
		},
		405: text('This endpoint only accepts POST.', 'Method not allowed'),
		429: {
			description:
				'Rate limit exceeded: the room has used its 50 upstream pages per minute, or the server private token pool has used its 300 pages per minute.',
			content: { 'application/json': { schema: robotEventsFetchError, example: { error: 'rate_limited' } } }
		},
		500: {
			description: 'Server misconfiguration: `ROOM_API_TOKEN_SEAL_KEY` is set but is not a valid 32-byte base64 key.',
			content: { 'application/json': { schema: robotEventsFetchError, example: { error: 'seal_key_invalid' } } }
		},
		502: {
			description: 'VEX Events rejected or failed the upstream request.',
			content: { 'application/json': { schema: robotEventsFetchError, example: { error: 'upstream_failed' } } }
		}
	}
});

roomApi.openapi(
	robotEventsFetchRoute,
	((c: Context<RoomApiEnv>) =>
		handleRobotEventsFetch(
			c.req.raw,
			c.env,
			c.env.WEBSOCKET_HIBERNATION_SERVER,
			(c.req as { valid: (target: 'json') => unknown }).valid('json')
		)) as never,
	((_result: { success: boolean }, c: Context<RoomApiEnv>) => {
		if (!_result.success) {
			return withApiCors(c.req.raw, Response.json({ error: 'invalid_request' }, { status: 400 }), ROBOT_EVENTS_FETCH_CORS_METHODS);
		}
	}) as never
);
roomApi.all(robotEventsFetchRoute.path, (c) => rejectRoomApiMethod(c.req.raw, ROBOT_EVENTS_FETCH_CORS_METHODS));

roomApi.doc('/api/v1/openapi.json', (c) => ({
	openapi: '3.0.0',
	info: {
		title: "Judges' Room API",
		version: 'v1',
		description: withRequestOrigin(ROOM_API_DESCRIPTION, c.req.url),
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
		{ name: 'Judge groups', description: 'Judge groups, the judges in each group, and the teams assigned to them.' },
		{ name: 'Award winners', description: 'Award results controlled by the Judge Advisor publication state.' },
		{
			name: 'API keys',
			description: 'Create a room API key from a join link. Later calls use the key this returns.'
		},
		{
			name: 'VEX Events',
			description: [
				"Fetch public VEX Events resources (`teams`, `rankings`, `skills`, `matches`) on behalf of a Judges' Room. This endpoint does not use a room API key.",
				"**What is a seal?** A seal is a short-lived, encrypted token issued by the server for a room (valid for 5 minutes). It carries the room ID and, if configured, the room's own VEX Events API Token. Using a seal lets the server authenticate the request and use the room's token directly without contacting the room or exposing the API token to browsers. The `eventId`, `divisionId`, and `resources` stay outside the seal in the request body."
			].join('\n\n')
		}
	]
}));

roomApi.get(
	'/api/docs',
	Scalar({
		url: '/api/v1/openapi.json',
		pageTitle: "Judges' Room API",
		darkMode: false
	})
);

roomApi.get('/api/skills/initialize-judges-room.md', (c) => {
	c.header('content-type', 'text/markdown; charset=utf-8');
	c.header('cache-control', 'public, max-age=300');
	c.header('access-control-allow-origin', '*');
	return c.body(withRequestOrigin(initializeJudgesRoomSkill, c.req.url));
});
