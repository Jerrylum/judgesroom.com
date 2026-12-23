import { Scalar } from '@scalar/hono-api-reference';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import {
	AccessApiErrorSchema,
	AccessResponseSchema,
	AddJudgeGroupRequestSchema,
	ApiJudgeGroupSchema,
	ApiJudgeSchema,
	AssignTeamGroupsRequestSchema,
	AwardApiErrorSchema,
	AwardsResponseSchema,
	AwardWinnersResponseSchema,
	EventApiErrorSchema,
	ReplaceAwardsRequestSchema,
	EventResponseSchema,
	PatchAccessRequestSchema,
	PatchEventRequestSchema,
	JudgeApiErrorSchema,
	JudgeGroupApiErrorSchema,
	JudgeGroupsResponseSchema,
	JudgeListSchema,
	JudgesResponseSchema,
	ReassignJudgeGroupTeamsRequestSchema,
	RemoveJudgeGroupRequestSchema,
	RemoveJudgeRequestSchema,
	RotateAccessRequestSchema,
	IssueApiKeyErrorSchema,
	IssueApiKeyRequestSchema,
	IssuedApiKeySchema,
	RobotEventsApiTokenApiErrorSchema,
	RobotEventsApiTokenStatusSchema,
	SetRobotEventsApiTokenRequestSchema,
	TeamApiErrorSchema,
	TeamsResponseSchema
} from '@judgesroom.com/protocol/src/room-api';
import {
	handleRoomApiRequest,
	ACCESS_CORS_METHODS,
	ACCESS_ROTATE_CORS_METHODS,
	AWARDS_CORS_METHODS,
	EVENT_CORS_METHODS,
	JUDGE_CORS_METHODS,
	JUDGE_GROUP_ASSIGNMENT_CORS_METHODS,
	handleIssueApiKeyRequest,
	ISSUE_API_KEY_CORS_METHODS,
	JUDGE_GROUP_CORS_METHODS,
	READ_CORS_METHODS,
	ROBOT_EVENTS_TOKEN_CORS_METHODS,
	TEAM_GROUP_ASSIGNMENT_CORS_METHODS,
	rejectRoomApiMethod,
	withApiCors,
	type RoomApiNamespace
} from './room-api';
import type { RoomApiStub } from './dispatch';
import initializeJudgesRoomSkill from '../../../docs/skills/initialize-judges-room.md';
import inviteJudgesSkill from '../../../docs/skills/invite-judges.md';
import setupVexEventsTokenSkill from '../../../docs/skills/setup-vex-events-token.md';
import awardCeremonyScriptSkill from '../../../docs/skills/award-ceremony-script.md';
import manageAwardsSkill from '../../../docs/skills/manage-awards.md';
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
		401: text(
			'Authentication failed: the API key is missing, invalid, revoked, or lacks the required scope, or the room no longer exists.',
			'Unauthorized'
		),
		405: text(`This endpoint only accepts ${method}.`, 'Method not allowed'),
		429: text(limit, 'Too Many Requests')
	};
}

const creditLimit =
	'Rate limit exceeded: this room has no credits left. One row read costs 1 credit, one row written costs 1,000 credits, and one room API request costs 200 credits. The room holds 1,800,000 credits and refills 300,000 every 10 seconds. This request was refused because the balance was already empty. Retry after credits return.';
const readLimit = creditLimit;
const writeLimit = creditLimit;
const readErrors = errorResponses('GET', readLimit);
const judgeWriteError = {
	description: 'The request body is invalid, the referenced judge group does not exist, or the room already has 100 judges.',
	content: {
		'application/json': {
			schema: JudgeApiErrorSchema,
			example: { error: 'unknown_judge_group' }
		}
	}
};

const judgeGroupWriteError = {
	description:
		"The request body is invalid, the referenced team or judge group does not exist, this is the room's last judge group, or the room already has 20 judge groups.",
	content: {
		'application/json': {
			schema: JudgeGroupApiErrorSchema,
			example: { error: 'unknown_judge_group' }
		}
	}
};

const eventExample = {
	eventName: 'Example Robotics Tournament',
	program: 'VIQRC',
	division: 1,
	eventGradeLevel: 'MS Only',
	judgingMethod: 'assigned',
	notebookSubmissionMethod: 'digital',
	notebookRubricScoreStep: 0.1,
	interviewRubricScoreStep: 0.1,
	judgingStep: 'award_deliberations',
	robotEventsSku: 'RE-VIQRC-26-1234',
	robotEventsEventId: 1234
};

const eventWriteError = {
	description: 'The request body is invalid, empty, or includes a field this endpoint cannot change.',
	content: {
		'application/json': {
			schema: EventApiErrorSchema,
			example: { error: 'invalid_request' }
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
	description: [
		'Returns public event metadata, the current judging stage (`judgingStep`), the notebook submission method, and the notebook and interview rubric score steps.',
		'**Scope:** `event:read`.'
	].join('\n\n'),
	responses: {
		200: {
			description: 'Event information.',
			content: {
				'application/json': {
					schema: EventResponseSchema,
					example: eventExample
				}
			}
		},
		...readErrors
	}
});

const patchEventRoute = createRoute({
	method: 'patch',
	path: '/api/v1/event',
	operationId: 'patchEvent',
	tags: ['Event'],
	security: [{ bearerAuth: [] }],
	summary: 'Update event settings',
	description: [
		'Updates the event name, judging method, notebook submission method, and rubric score steps.',
		[
			'- Every field is optional. At least one field is required. Omitted fields stay unchanged.',
			'- `judgingMethod` does not move or unassign teams.',
			'- Changing `notebookSubmissionMethod` updates notebook review statuses for the new method.',
			'- Changing a score step does not rewrite existing rubric scores.',
			'- This call cannot change `judgingStep`, program, grade level, or the VEX Events link.'
		].join('\n'),
		'**Scope:** `event:write`.'
	].join('\n\n'),
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: PatchEventRequestSchema,
					example: {
						eventName: 'Example Robotics Tournament',
						judgingMethod: 'assigned',
						notebookSubmissionMethod: 'physical',
						notebookRubricScoreStep: 0.5,
						interviewRubricScoreStep: 0.1
					}
				}
			}
		}
	},
	responses: {
		200: {
			description: 'Event information after the update.',
			content: {
				'application/json': {
					schema: EventResponseSchema,
					example: { ...eventExample, notebookSubmissionMethod: 'physical', notebookRubricScoreStep: 0.5 }
				}
			}
		},
		400: eventWriteError,
		...errorResponses('PATCH', writeLimit)
	}
});

const teamExample = {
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
};

const teamWriteError = {
	description: 'The request body is invalid, a team number is repeated, or a team number is not in this room.',
	content: {
		'application/json': {
			schema: TeamApiErrorSchema,
			example: { error: 'unknown_team' }
		}
	}
};

const teamsRoute = createRoute({
	method: 'get',
	path: '/api/v1/teams',
	operationId: 'getTeams',
	tags: ['Teams'],
	security: [{ bearerAuth: [] }],
	summary: 'List teams',
	description: [
		'Returns the public team directory sorted by team number. Internal IDs and engineering notebook details are omitted.',
		'**Scope:** `teams:read`.'
	].join('\n\n'),
	responses: {
		200: {
			description: 'Public team directory.',
			content: {
				'application/json': {
					schema: TeamsResponseSchema,
					example: {
						teams: [teamExample]
					}
				}
			}
		},
		...readErrors
	}
});

const assignTeamGroupsRoute = createRoute({
	method: 'post',
	path: '/api/v1/teams/groups',
	operationId: 'assignTeamGroups',
	tags: ['Teams'],
	security: [{ bearerAuth: [] }],
	summary: 'Assign teams to team groups',
	description: [
		'Places one or more teams into event-defined team groups. These groups are not judge groups.',
		[
			'- Use `teamNumber` values returned by `GET /api/v1/teams`.',
			'- Teams may go to different groups in one request.',
			'- A new group name creates that group by placing a team in it.',
			'- Teams omitted from the list keep their current group.'
		].join('\n'),
		'**Scope:** `teams:write`.'
	].join('\n\n'),
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: AssignTeamGroupsRequestSchema,
					example: [
						{ teamNumber: '123A', group: 'Organization A' },
						{ teamNumber: '456B', group: 'Organization B' }
					]
				}
			}
		}
	},
	responses: {
		200: {
			description: 'Public team directory after the teams were placed in groups.',
			content: {
				'application/json': {
					schema: TeamsResponseSchema,
					example: { teams: [{ ...teamExample, group: 'Organization A' }] }
				}
			}
		},
		400: teamWriteError,
		...errorResponses('POST', writeLimit)
	}
});

const awardsExample = {
	performance_awards: [
		{
			name: 'Teamwork Champion Award',
			type: 'performance',
			acceptedGrades: ['Elementary School', 'Middle School'],
			winnersCount: 2,
			requireNotebook: false,
			requireTeamInterview: false
		}
	],
	judged_awards: [
		{
			name: 'Excellence Award',
			type: 'judged',
			acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
			winnersCount: 1,
			requireNotebook: true,
			requireTeamInterview: true
		},
		{
			name: 'Design Award',
			type: 'judged',
			acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
			winnersCount: 1,
			requireNotebook: true,
			requireTeamInterview: true
		},
		{
			name: 'Community Choice Award',
			type: 'judged',
			acceptedGrades: ['Middle School'],
			winnersCount: 1,
			requireNotebook: false,
			requireTeamInterview: true
		}
	],
	volunteer_nominated_awards: []
};

const awardsWriteExample = {
	performance_awards: [{ name: 'Teamwork Champion Award', winnersCount: 2 }],
	judged_awards: [
		{ name: 'Excellence Award', winnersCount: 1 },
		{ name: 'Design Award', winnersCount: 1 },
		{
			name: 'Community Choice Award',
			acceptedGrades: ['Middle School'],
			winnersCount: 1,
			requireNotebook: false,
			requireTeamInterview: true
		}
	],
	volunteer_nominated_awards: []
};

const awardWriteError = {
	description:
		'The request body is invalid, an official award is not available for this event, Excellence Award or Design Award is missing or out of order, or an existing award changed category.',
	content: {
		'application/json': {
			schema: AwardApiErrorSchema,
			example: { error: 'required_award' }
		}
	}
};

const awardsRoute = createRoute({
	method: 'get',
	path: '/api/v1/awards',
	operationId: 'getAwards',
	tags: ['Awards'],
	security: [{ bearerAuth: [] }],
	summary: 'List configured awards',
	description: [
		'Returns the configured awards grouped into three categories: performance, judged, and volunteer nominated. Excellence Award and Design Award always appear under those names; on a blended event, `winnersCount: 2` indicates separate grade-level awards.',
		'**Scope:** `awards:read`.'
	].join('\n\n'),
	responses: {
		200: {
			description: 'Configured awards in display order.',
			content: {
				'application/json': {
					schema: AwardsResponseSchema,
					example: awardsExample
				}
			}
		},
		...readErrors
	}
});

const replaceAwardsRoute = createRoute({
	method: 'post',
	path: '/api/v1/awards',
	operationId: 'replaceAwards',
	tags: ['Awards'],
	security: [{ bearerAuth: [] }],
	summary: 'Replace the award list',
	description: [
		"Replaces the room's configured awards. The order of items within each array sets their display order in that category.",
		[
			'- **Official awards:** include only `name` and `winnersCount`. The server populates `type`, `acceptedGrades`, `requireNotebook`, and `requireTeamInterview` from the official catalog.',
			'- **Custom awards:** include `name`, `acceptedGrades`, `winnersCount`, `requireNotebook`, and `requireTeamInterview`. You can update these fields on an existing custom award.',
			'- **Excellence Award and Design Award:** must be the first two items in `judged_awards`. Single-grade events require `winnersCount: 1`; blended events allow `1` or `2` (one per grade level). Switching between `1` and `2` resets rankings and final nominations for that award.',
			'- **Categories and removals:** an existing award cannot be moved to another category. Any award omitted from the request is removed along with its rankings, final nominations, and no-winner marks; notebook and interview rubrics are kept.'
		].join('\n'),
		'**Scope:** `awards:write`.'
	].join('\n\n'),
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: ReplaceAwardsRequestSchema,
					example: awardsWriteExample
				}
			}
		}
	},
	responses: {
		200: {
			description: 'Configured awards after the list was replaced.',
			content: {
				'application/json': {
					schema: AwardsResponseSchema,
					example: awardsExample
				}
			}
		},
		400: awardWriteError,
		...errorResponses('POST', writeLimit)
	}
});

const awardWinnersRoute = createRoute({
	method: 'get',
	path: '/api/v1/award-winners',
	operationId: 'getAwardWinners',
	tags: ['Award winners'],
	security: [{ bearerAuth: [] }],
	summary: 'List published award winners',
	description: [
		'Returns award winners in room display order. `awards` is empty (`[]`) until a Judge Advisor publishes winners, and becomes empty again if they are unpublished.',
		'**Scope:** `award_winners:read`.'
	].join('\n\n'),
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

const accessExample = {
	roomId: 'Ab3-_xY9QRstuvW012',
	accessControlEnabled: true,
	judgeAdvisor: { authToken: 'JaTokenExmpl' },
	judges: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Alex Chen', authToken: 'JudgeTokenEx' }]
};

const accessWriteError = {
	description: 'The request body is invalid, access control is off, or the referenced judge does not exist.',
	content: {
		'application/json': {
			schema: AccessApiErrorSchema,
			example: { error: 'access_control_disabled' }
		}
	}
};

const accessRoute = createRoute({
	method: 'get',
	path: '/api/v1/access',
	operationId: 'getAccess',
	tags: ['Access'],
	security: [{ bearerAuth: [] }],
	summary: 'Read room access',
	description: [
		'Returns the room id and, while access control is on, the join-link token for the Judge Advisor and each judge. When access control is off, every `authToken` is `null`. Clients build `/join?roomId=...` and add `&auth=...` only when a token is present. `GET /api/v1/judges` never returns these tokens.',
		'**Scope:** `access:read`. Holding this scope is equivalent to holding every current join link.'
	].join('\n\n'),
	responses: {
		200: {
			description: 'Room id, access-control state, and join-link tokens.',
			content: {
				'application/json': {
					schema: AccessResponseSchema,
					example: accessExample
				}
			}
		},
		...readErrors
	}
});

const patchAccessRoute = createRoute({
	method: 'patch',
	path: '/api/v1/access',
	operationId: 'patchAccess',
	tags: ['Access'],
	security: [{ bearerAuth: [] }],
	summary: 'Turn access control on or off',
	description: [
		'Turns access control on or off.',
		[
			'- **Turning on:** issues a new Judge Advisor token, enables access control, and disconnects every connected client.',
			'- **Turning off:** disables access control and disconnects every connected client. Stored tokens stay in the room and are hidden until access control is turned on again.',
			'- **Unchanged setting:** tokens and sessions stay as they are.'
		].join('\n'),
		'Success returns the same body as `GET /api/v1/access`, so a write-only key can receive a newly issued Judge Advisor token.',
		'**Scope:** `access:write`.'
	].join('\n\n'),
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: PatchAccessRequestSchema,
					example: { accessControlEnabled: true }
				}
			}
		}
	},
	responses: {
		200: {
			description: 'Room access after the setting was applied.',
			content: {
				'application/json': {
					schema: AccessResponseSchema,
					example: accessExample
				}
			}
		},
		400: {
			description: 'The request body is invalid.',
			content: {
				'application/json': {
					schema: AccessApiErrorSchema,
					example: { error: 'invalid_request' }
				}
			}
		},
		...errorResponses('PATCH', writeLimit)
	}
});

const rotateAccessRoute = createRoute({
	method: 'post',
	path: '/api/v1/access/rotate',
	operationId: 'rotateAccess',
	tags: ['Access'],
	security: [{ bearerAuth: [] }],
	summary: 'Rotate a join-link token',
	description: [
		'Replaces one join-link token and disconnects devices that were using the previous token.',
		[
			'- `{ "target": "judge_advisor" }` rotates the Judge Advisor token and disconnects every Judge Advisor device.',
			'- `{ "judgeId": "..." }` rotates that judge and disconnects that judge\'s devices.',
			'- Rotation is rejected with `access_control_disabled` while access control is off.',
			'- An unknown `judgeId` is rejected with `unknown_judge`.'
		].join('\n'),
		'Success returns the same body as `GET /api/v1/access`.',
		'**Scope:** `access:write`.'
	].join('\n\n'),
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: RotateAccessRequestSchema,
					example: { target: 'judge_advisor' }
				}
			}
		}
	},
	responses: {
		200: {
			description: 'Room access after the token was rotated.',
			content: {
				'application/json': {
					schema: AccessResponseSchema,
					example: accessExample
				}
			}
		},
		400: accessWriteError,
		...errorResponses('POST', writeLimit)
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
	description: ['Returns every judge in the room. Judge access tokens are never included.', '**Scope:** `judges:read`.'].join('\n\n'),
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
	description: [
		'Creates a new judge or updates the name and judge group of an existing judge.',
		[
			'- Creating a new judge counts toward the room limit of **100 judges**.',
			'- Updating an existing judge preserves their access token. Access tokens are never returned.',
			'- The referenced `groupId` must already exist.'
		].join('\n'),
		'**Scope:** `judges:write`.'
	].join('\n\n'),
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
	description: [
		'Removes a single judge from the room.',
		[
			'- Any devices signed in as that judge are disconnected.',
			'- Rubrics scored by the judge are permanently deleted.',
			'- Removing an unknown `judgeId` succeeds with `204`.'
		].join('\n'),
		'**Scope:** `judges:write`.'
	].join('\n\n'),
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
	description: [
		'Replaces the entire judge roster with the submitted list (up to **100 judges**).',
		[
			'- Judges omitted from the list are removed and disconnected, and rubrics they scored are permanently deleted.',
			'- Existing judges kept in the list retain their access tokens.'
		].join('\n'),
		'**Scope:** `judges:write`.'
	].join('\n\n'),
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
	description: [
		'Returns every judge group along with its judges, its assigned teams, and any `unassignedTeams` not yet placed in a group. Judge access tokens are never included.',
		'**Scope:** `judge_groups:read`.'
	].join('\n\n'),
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

const updateJudgeGroupRoute = createRoute({
	method: 'post',
	path: '/api/v1/judge-groups',
	operationId: 'updateJudgeGroup',
	tags: ['Judge groups'],
	security: [{ bearerAuth: [] }],
	summary: 'Create or update a judge group',
	description: [
		'Creates a new empty judge group, or updates the name of an existing one (up to **20 judge groups** per room).',
		[
			'- A new `id` creates an empty group and counts toward the room limit.',
			"- An existing `id` updates that group's name. Judges, team assignments, rankings, and final nominations stay on the group.",
			'- This call does not assign teams.'
		].join('\n'),
		'**Scope:** `judge_groups:write`.'
	].join('\n\n'),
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
			description: 'The judge group after it was saved. A new group has no judges or assigned teams.',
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
	description: [
		'Removes a judge group from the room.',
		[
			'- Judges in the group are removed and disconnected, and rubrics they scored are permanently deleted.',
			'- Teams assigned to the group become unassigned.',
			'- Rankings and final nominations stored for that group are permanently deleted.',
			'- The room must keep at least **1** judge group. Removing an unknown `judgeGroupId` succeeds with `204`.'
		].join('\n'),
		'**Scope:** `judge_groups:write`.'
	].join('\n\n'),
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
	description: [
		'Moves one or more teams to existing judge groups.',
		[
			'- Use `teamId` values returned by `GET /api/v1/judge-groups`.',
			'- Reviewed teams, award rankings, and final nominations remain with the previous group.'
		].join('\n'),
		'**Scope:** `judge_groups:write`.'
	].join('\n\n'),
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
	description: 'Room API key created by a Judge Advisor. Pass as `Authorization: Bearer jr_...`.'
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

mount(eventRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getEvent', keyIdHex }), EVENT_CORS_METHODS);
mountJson(
	patchEventRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'patchEvent', keyIdHex, body }),
	EVENT_CORS_METHODS
);
roomApi.all(eventRoute.path, (c) => rejectRoomApiMethod(c.req.raw, EVENT_CORS_METHODS));
mount(teamsRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getTeams', keyIdHex }));
roomApi.all(teamsRoute.path, (c) => rejectRoomApiMethod(c.req.raw, READ_CORS_METHODS));
mountJson(
	assignTeamGroupsRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'assignTeamGroups', keyIdHex, body }),
	TEAM_GROUP_ASSIGNMENT_CORS_METHODS
);
roomApi.all(assignTeamGroupsRoute.path, (c) => rejectRoomApiMethod(c.req.raw, TEAM_GROUP_ASSIGNMENT_CORS_METHODS));

mount(judgesRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getJudges', keyIdHex }), JUDGE_CORS_METHODS);
mountJson(updateJudgeRoute, (stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'updateJudge', keyIdHex, body }));
mountJson(removeJudgeRoute, (stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'removeJudge', keyIdHex, body }));
mountJson(replaceJudgesRoute, (stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'replaceJudges', keyIdHex, body }));
roomApi.all('/api/v1/judges', (c) => rejectRoomApiMethod(c.req.raw, JUDGE_CORS_METHODS));

mount(judgeGroupsRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getJudgeGroups', keyIdHex }), JUDGE_GROUP_CORS_METHODS);
mountJson(
	updateJudgeGroupRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'updateJudgeGroup', keyIdHex, body }),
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

mount(awardsRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getAwards', keyIdHex }), AWARDS_CORS_METHODS);
mountJson(
	replaceAwardsRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'replaceAwards', keyIdHex, body }),
	AWARDS_CORS_METHODS
);
roomApi.all(awardsRoute.path, (c) => rejectRoomApiMethod(c.req.raw, AWARDS_CORS_METHODS));

mount(awardWinnersRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getAwardWinners', keyIdHex }));
roomApi.all(awardWinnersRoute.path, (c) => rejectRoomApiMethod(c.req.raw, READ_CORS_METHODS));

mount(accessRoute, (stub, keyIdHex) => stub.handleApiRequest({ operation: 'getAccess', keyIdHex }), ACCESS_CORS_METHODS);
mountJson(
	patchAccessRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'patchAccess', keyIdHex, body }),
	ACCESS_CORS_METHODS
);
roomApi.all(accessRoute.path, (c) => rejectRoomApiMethod(c.req.raw, ACCESS_CORS_METHODS));
mountJson(
	rotateAccessRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'rotateAccess', keyIdHex, body }),
	ACCESS_ROTATE_CORS_METHODS
);
roomApi.all(rotateAccessRoute.path, (c) => rejectRoomApiMethod(c.req.raw, ACCESS_ROTATE_CORS_METHODS));

const issueApiKeyRoute = createRoute({
	method: 'post',
	path: '/api/v1/rooms/{roomId}/api-keys',
	operationId: 'createApiKeyFromJoin',
	tags: ['API keys'],
	summary: 'Create an API key from a join link',
	description: [
		'Creates a new API key for the room specified in `roomId`. This endpoint does not use an existing room API key.',
		[
			'- **Access control on:** pass the Judge Advisor `auth` token from the join link. Judge tokens are rejected with `401`.',
			'- **Access control off:** `auth` is ignored.',
			'- The returned `token` is shown only once. A room can hold up to **10 API keys**.'
		].join('\n'),
		'The room shares one credit budget with every other request. A body that fails validation does not run the write.'
	].join('\n\n'),
	request: {
		params: z.object({
			roomId: z.string().meta({ description: 'Room ID from the `roomId` query parameter of a join link.' })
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
		'**Refetch flow** — when a room asks a browser to refetch cached resources, it includes instructions for how to download them:',
		[
			'- **Room token (BYOT) or server private pool available:** the room instructs the browser to call this endpoint, supplying a `sealToken` (`authMethod: "seal"`) on deployments with a seal key or `authMethod: "room"` on deployments without one.',
			"- **Neither token available:** the room instructs the browser to fetch directly using the client's public token pool, bypassing this endpoint."
		].join('\n'),
		'**Authentication** — the server accepts one mode depending on whether a seal key is configured:',
		[
			'- `authMethod: "seal"` (deployments with a seal key): send `sealToken`. The server decrypts and verifies the seal directly without contacting the room.',
			'- `authMethod: "room"` (self-hosted or local deployments without a seal key): send `roomId`, plus `authToken` (a judge or Judge Advisor token) when room access control is enabled. When access control is off, `authToken` is ignored. An unknown room returns `401`.'
		].join('\n'),
		'**API token pools** — a pool is a set of VEX Events API Tokens shared by many clients or rooms:',
		[
			"- **Room private token:** if the room has its own VEX Events API Token, the server uses it directly. Requests still count toward the room's limit of 50 upstream pages per minute.",
			'- **Server private token pool:** if the room has no token of its own, the server picks one token from its private pool consistently based on the room ID. Each upstream page counts toward both the room limit (50 pages/min) and the shared pool limit (300 pages/min across the pool).',
			'- **Client public token pool (`409 use_client_pool`):** if this endpoint is called when neither the room nor the server has a token, it returns `409` with `useClientPool: true` so the client can fall back to its public token pool.'
		].join('\n'),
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
				'Wrong `authMethod` for this server (`seal_required` or `room_required`), or no VEX Events API Token is available on the room or server (`use_client_pool`, telling the client to fetch with its public token pool).',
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

const getRobotEventsApiTokenStatusRoute = createRoute({
	method: 'get',
	path: '/api/v1/robotevents/token',
	operationId: 'getRobotEventsApiTokenStatus',
	tags: ['VEX Events'],
	security: [{ bearerAuth: [] }],
	summary: 'Get whether the room VEX Events API Token is set',
	description: [
		'Reports whether this room has its own private VEX Events API Token. The token itself is never returned.',
		'`configured` is `true` when a room token is saved, and `false` when the room uses the server private token pool or the client public token pool.',
		'**Scope:** `robotevents:read`.'
	].join('\n\n'),
	responses: {
		200: {
			description: 'Whether this room has a private VEX Events API Token. The token is not included.',
			content: {
				'application/json': {
					schema: RobotEventsApiTokenStatusSchema,
					example: { configured: false }
				}
			}
		},
		...errorResponses('GET', readLimit)
	}
});

const setRobotEventsApiTokenRoute = createRoute({
	method: 'put',
	path: '/api/v1/robotevents/token',
	operationId: 'setRobotEventsApiToken',
	tags: ['VEX Events'],
	security: [{ bearerAuth: [] }],
	summary: 'Set the room VEX Events API Token',
	description: [
		"Saves this room's private VEX Events API Token, or clears it when `token` is an empty string. The token is never returned.",
		[
			'- **Room private token:** when a token is saved, VEX Events downloads use it. Those pages count toward the room limit of 50 per minute and do not use the server private token pool.',
			'- **Clearing the token:** an empty `token` removes the saved value. The room then uses the server private token pool when the server has one, or the client public token pool when it does not.',
			'- The response reports only whether a token is configured.'
		].join('\n'),
		'**Scope:** `robotevents:write`.'
	].join('\n\n'),
	request: {
		body: {
			required: true,
			content: {
				'application/json': {
					schema: SetRobotEventsApiTokenRequestSchema,
					example: { token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example' }
				}
			}
		}
	},
	responses: {
		200: {
			description: 'Whether this room now has a private VEX Events API Token. The token is not included.',
			content: {
				'application/json': {
					schema: RobotEventsApiTokenStatusSchema,
					example: { configured: true }
				}
			}
		},
		400: {
			description: 'The request body is missing required fields or contains invalid values.',
			content: {
				'application/json': {
					schema: RobotEventsApiTokenApiErrorSchema,
					example: { error: 'invalid_request' }
				}
			}
		},
		...errorResponses('PUT', writeLimit)
	}
});

mount(
	getRobotEventsApiTokenStatusRoute,
	(stub, keyIdHex) => stub.handleApiRequest({ operation: 'getRobotEventsApiTokenStatus', keyIdHex }),
	ROBOT_EVENTS_TOKEN_CORS_METHODS
);
mountJson(
	setRobotEventsApiTokenRoute,
	(stub, keyIdHex, body) => stub.handleApiRequest({ operation: 'setRobotEventsApiToken', keyIdHex, body }),
	ROBOT_EVENTS_TOKEN_CORS_METHODS
);
roomApi.all(setRobotEventsApiTokenRoute.path, (c) => rejectRoomApiMethod(c.req.raw, ROBOT_EVENTS_TOKEN_CORS_METHODS));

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
		{
			name: 'Event',
			description:
				'Public event metadata, judging progress, notebook submission mode, and rubric score steps. Reading and writing require separate scopes.'
		},
		{
			name: 'Teams',
			description:
				'Public directory of teams competing in the room, and the event-defined team groups those teams belong to. Reading and writing require separate scopes.'
		},
		{ name: 'Judges', description: 'View or manage the judge roster. Reading and writing require separate scopes.' },
		{
			name: 'Judge groups',
			description: 'View or manage judge groups, their judges, and team assignments. Reading and writing require separate scopes.'
		},
		{
			name: 'Awards',
			description:
				'Award configuration for the room. Reading and writing require separate scopes. Published winners stay on the award-winners endpoint.'
		},
		{ name: 'Award winners', description: 'Published award winners, controlled by the Judge Advisor.' },
		{
			name: 'Access',
			description:
				'Room id and join-link tokens for the Judge Advisor and each judge. Reading and writing require separate scopes. Tokens are returned only while access control is on.'
		},
		{
			name: 'VEX Events',
			description: [
				"Fetch public VEX Events resources (`teams`, `rankings`, `skills`, `matches`) on behalf of a Judges' Room, read whether the room has a private VEX Events API Token, and set that token.",
				'**What is an API token pool?** A VEX Events API Token authenticates those downloads. A pool is a set of tokens that many clients or rooms share, so one token is not used by every request.',
				[
					'- **Room private token:** a token saved on this room with `PUT /api/v1/robotevents/token`. `GET /api/v1/robotevents/token` reports whether one is saved. Downloads use this token when it is set. Those pages count toward the room limit of 50 per minute.',
					"- **Server private token pool:** tokens configured on the Judges' Room server. A room without its own token uses one token from this pool. The same room always receives the same pool token. Those pages count toward both the room limit (50 per minute) and a shared pool limit (300 per minute).",
					"- **Client public token pool:** tokens built into the Judges' Room client. When neither the room nor the server has a token, the browser fetches VEX Events itself with this pool."
				].join('\n'),
				"**What is a seal?** A seal is a short-lived, encrypted token (valid for 5 minutes) issued by a room when it instructs a browser to refetch on a deployment with a seal key. It carries the room ID and, if configured, the room's own VEX Events API Token. Passing the seal to this endpoint lets the server authenticate the request and use the room's token directly without contacting the room or exposing the API token to browsers. The `eventId`, `divisionId`, and `resources` stay outside the seal in the request body."
			].join('\n\n')
		},
		{
			name: 'API keys',
			description: 'Bootstrap a room API key from a join link without an existing key.'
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

const API_SKILLS: readonly { path: string; content: string }[] = [
	{ path: '/api/skills/initialize-judges-room.md', content: initializeJudgesRoomSkill },
	{ path: '/api/skills/invite-judges.md', content: inviteJudgesSkill },
	{ path: '/api/skills/setup-vex-events-token.md', content: setupVexEventsTokenSkill },
	{ path: '/api/skills/award-ceremony-script.md', content: awardCeremonyScriptSkill },
	{ path: '/api/skills/manage-awards.md', content: manageAwardsSkill }
];

for (const skill of API_SKILLS) {
	roomApi.get(skill.path, (c) => {
		c.header('content-type', 'text/markdown; charset=utf-8');
		c.header('cache-control', 'public, max-age=300');
		c.header('access-control-allow-origin', '*');
		return c.body(withRequestOrigin(skill.content, c.req.url));
	});
}
