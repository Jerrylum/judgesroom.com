import { z } from 'zod';
import { AwardNameSchema, AwardSchema, AwardTypeSchema, GradeSchema, ProgramSchema } from './award';
import {
	DivisionIdSchema,
	EventGradeLevelSchema,
	EventNameSchema,
	RobotEventsEventIdSchema,
	RobotEventsSkuSchema,
	RubricScoreStepSchema
} from './event';
import {
	JudgeGroupSchema,
	JudgeSchema,
	JudgingMethodSchema,
	JudgingStepSchema,
	ReassignTeamInputSchema,
	RemoveJudgeInputSchema
} from './judging';
import { ApiScopeSchema } from './api-scope';
import { AuthTokenSchema } from './access';
import { RoomIdSchema } from './room-id';
import { NotebookSubmissionMethodSchema, TeamGroupNameSchema, TeamInfoSchema, TeamNumberSchema } from './team';

/** Public event identity returned by GET /api/v1/event. */
export const EventResponseSchema = z
	.object({
		eventName: EventNameSchema.meta({ description: 'Name of the event configured in this room.' }),
		program: ProgramSchema.meta({ description: 'VEX Robotics competition program.' }),
		division: DivisionIdSchema.nullable().meta({ description: 'RobotEvents division id, or null when no division is linked.' }),
		eventGradeLevel: EventGradeLevelSchema.meta({ description: 'Grade-level configuration for this event.' }),
		judgingMethod: JudgingMethodSchema.meta({ description: 'How teams are assigned to judges.' }),
		notebookSubmissionMethod: NotebookSubmissionMethodSchema.meta({
			description: 'How engineering notebooks are submitted. digital opens a link. physical is reviewed in person, without links.'
		}),
		notebookRubricScoreStep: RubricScoreStepSchema.meta({
			description: 'Slider increment for notebook rubrics. Any positive finite number.'
		}),
		interviewRubricScoreStep: RubricScoreStepSchema.meta({
			description: 'Slider increment for interview rubrics. Any positive finite number.'
		}),
		judgingStep: JudgingStepSchema.meta({
			description: 'Current judging workflow step. Award winners are public only when this is winners_released.'
		}),
		robotEventsSku: RobotEventsSkuSchema.nullable().meta({ description: 'RobotEvents event SKU, or null when not linked.' }),
		robotEventsEventId: RobotEventsEventIdSchema.nullable().meta({
			description: 'RobotEvents event id, or null when not linked.'
		})
	})
	.meta({
		id: 'Event',
		description: 'Public event identity. Available at every judging step to a key with event:read.'
	});
export type EventResponse = z.infer<typeof EventResponseSchema>;

export const PatchEventRequestSchema = z
	.object({
		eventName: EventNameSchema.optional().meta({ description: 'Name of the event configured in this room.' }),
		judgingMethod: JudgingMethodSchema.optional().meta({ description: 'How teams are assigned to judges.' }),
		notebookSubmissionMethod: NotebookSubmissionMethodSchema.optional().meta({
			description: 'How engineering notebooks are submitted. digital opens a link. physical is reviewed in person, without links.'
		}),
		notebookRubricScoreStep: RubricScoreStepSchema.optional().meta({
			description: 'Slider increment for notebook rubrics. Any positive finite number.'
		}),
		interviewRubricScoreStep: RubricScoreStepSchema.optional().meta({
			description: 'Slider increment for interview rubrics. Any positive finite number.'
		})
	})
	.strict()
	.refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required.' })
	.meta({
		id: 'PatchEvent',
		description:
			'Updates event name, judging method, notebook submission method, and rubric score steps. Omitted fields stay unchanged. At least one field is required.'
	});
export type PatchEventRequest = z.infer<typeof PatchEventRequestSchema>;

export const EventApiErrorSchema = z
	.object({
		error: z.enum(['invalid_request']).meta({
			description: 'invalid_request: the JSON body does not match the schema, or no writable field was sent.'
		})
	})
	.meta({ id: 'EventApiError', description: 'Why an event write was rejected.' });
export type EventApiError = z.infer<typeof EventApiErrorSchema>;

/** One team in GET /api/v1/teams. Notebook fields stay inside the room. */
export const TeamResponseSchema = TeamInfoSchema.omit({ id: true })
	.extend({
		number: TeamInfoSchema.shape.number.meta({ description: 'Competition team number.' }),
		name: TeamInfoSchema.shape.name.meta({ description: 'Full team name.' }),
		shortName: TeamInfoSchema.shape.shortName.meta({ description: 'Short team name.' }),
		school: TeamInfoSchema.shape.school.meta({ description: 'School or organization name.' }),
		city: TeamInfoSchema.shape.city.meta({ description: 'Team city.' }),
		state: TeamInfoSchema.shape.state.meta({ description: 'Team state, province, or region.' }),
		country: TeamInfoSchema.shape.country.meta({ description: 'Team country.' }),
		grade: TeamInfoSchema.shape.grade.meta({ description: 'Team grade level.' }),
		group: TeamInfoSchema.shape.group.meta({ description: 'Event-defined team group.' }),
		absent: z.boolean().meta({ description: 'Whether the team is marked absent in this room.' })
	})
	.meta({ id: 'Team', description: 'Public team details. Internal ids and notebook information are omitted.' });
export type TeamResponse = z.infer<typeof TeamResponseSchema>;

export const TeamsResponseSchema = z
	.object({
		teams: z.array(TeamResponseSchema).meta({ description: 'Teams ordered by team number.' })
	})
	.meta({
		id: 'Teams',
		description: 'Public team directory, ordered by team number. Available at every judging step to a key with teams:read.'
	});
export type TeamsResponse = z.infer<typeof TeamsResponseSchema>;

export const AssignTeamGroupsRequestSchema = z
	.array(
		z.object({
			teamNumber: TeamNumberSchema.meta({
				description: 'Competition team number from GET /api/v1/teams.'
			}),
			group: TeamGroupNameSchema.meta({
				description: 'Event-defined team group name. A new name creates that group by placing a team in it.'
			})
		})
	)
	.min(1)
	.meta({
		id: 'AssignTeamGroups',
		description: 'Places one or many teams into team groups. Teams may go to different groups. Teams omitted from the list keep their current group.'
	});
export type AssignTeamGroupsRequest = z.infer<typeof AssignTeamGroupsRequestSchema>;

export const TeamApiErrorSchema = z
	.object({
		error: z.enum(['invalid_request', 'unknown_team']).meta({
			description:
				'invalid_request: the JSON body does not match the schema, or a team number is repeated. unknown_team: the team number is not in this room.'
		})
	})
	.meta({ id: 'TeamApiError', description: 'Why a team group write was rejected.' });
export type TeamApiError = z.infer<typeof TeamApiErrorSchema>;

const AwardWinnersCountSchema = z.number().int().min(1).max(10000);

export const OfficialAwardWriteSchema = z
	.object({
		name: AwardNameSchema.meta({ description: 'Official award name for this room, including Excellence Award and Design Award.' }),
		winnersCount: AwardWinnersCountSchema.meta({
			description:
				'Number of winners. Excellence Award and Design Award use 1, or 2 on a blended event. Other official awards use 1 to 10000.'
		})
	})
	.strict()
	.meta({
		id: 'OfficialAwardWrite',
		description: 'Official award entry. Provide only name and winnersCount; all other fields come from the official catalog.'
	});
export type OfficialAwardWrite = z.infer<typeof OfficialAwardWriteSchema>;

export const CustomAwardWriteSchema = z
	.object({
		name: AwardNameSchema.meta({ description: 'Custom award name. It cannot match an official award for this room.' }),
		acceptedGrades: z.array(GradeSchema).min(1).meta({
			description: 'Grades that can win this award. Each grade must belong to this event.'
		}),
		winnersCount: AwardWinnersCountSchema.meta({ description: 'Number of winners, from 1 to 10000.' }),
		requireNotebook: z.boolean().meta({ description: 'Whether a team needs a notebook to be eligible.' }),
		requireTeamInterview: z.boolean().meta({ description: 'Whether a team needs an interview to be eligible.' })
	})
	.strict()
	.meta({
		id: 'CustomAwardWrite',
		description:
			'Custom award entry. The award category is determined by the array it appears in. You can update acceptedGrades, winnersCount, requireNotebook, and requireTeamInterview on an existing custom award.'
	});
export type CustomAwardWrite = z.infer<typeof CustomAwardWriteSchema>;

export const AwardWriteSchema = z.union([OfficialAwardWriteSchema, CustomAwardWriteSchema]);
export type AwardWrite = z.infer<typeof AwardWriteSchema>;

export const AwardsResponseSchema = z
	.object({
		performance_awards: z.array(AwardSchema).meta({ description: 'Performance awards in display order.' }),
		judged_awards: z.array(AwardSchema).meta({
			description: 'Judged awards in display order. Excellence Award and Design Award are first.'
		}),
		volunteer_nominated_awards: z.array(AwardSchema).meta({ description: 'Volunteer nominated awards in display order.' })
	})
	.meta({
		id: 'Awards',
		description:
			'Configured awards for a key with awards:read. Excellence Award and Design Award always appear under those names; on a blended event, winnersCount 2 indicates separate grade-level awards.'
	});
export type AwardsResponse = z.infer<typeof AwardsResponseSchema>;

export const ReplaceAwardsRequestSchema = z
	.object({
		performance_awards: z.array(AwardWriteSchema).meta({ description: 'Performance awards in display order.' }),
		judged_awards: z.array(AwardWriteSchema).meta({
			description: 'Judged awards in display order. The first two must be Excellence Award, then Design Award.'
		}),
		volunteer_nominated_awards: z.array(AwardWriteSchema).meta({ description: 'Volunteer nominated awards in display order.' })
	})
	.strict()
	.meta({
		id: 'ReplaceAwards',
		description:
			'Replaces the configured awards for the room. For official awards, provide name and winnersCount. For custom awards, provide name, acceptedGrades, winnersCount, requireNotebook, and requireTeamInterview. Any omitted award is removed; Excellence Award and Design Award are required.'
	});
export type ReplaceAwardsRequest = z.infer<typeof ReplaceAwardsRequestSchema>;

export const AwardApiErrorSchema = z
	.object({
		error: z.enum(['invalid_request', 'award_not_available', 'required_award', 'award_type_locked']).meta({
			description:
				'invalid_request: the JSON body does not match the schema, a name is repeated, a grade-specific Excellence or Design name was sent, or Excellence and Design winner counts do not match the event grade level. award_not_available: the official award is not available for this program and grade level. required_award: Excellence Award or Design Award is missing, or they are not the first two judged awards. award_type_locked: an existing award was placed in a different category.'
		})
	})
	.meta({ id: 'AwardApiError', description: 'Why an awards write was rejected.' });
export type AwardApiError = z.infer<typeof AwardApiErrorSchema>;

export const AwardWinnerTeamResponseSchema = z
	.object({
		number: TeamInfoSchema.shape.number.meta({ description: 'Competition team number.' }),
		name: TeamInfoSchema.shape.name.meta({ description: 'Full team name.' }),
		school: TeamInfoSchema.shape.school.meta({ description: 'School or organization name.' }),
		city: TeamInfoSchema.shape.city.meta({ description: 'Team city.' }),
		grade: GradeSchema.meta({ description: 'Team grade level.' })
	})
	.meta({ id: 'AwardWinnerTeam' });
export type AwardWinnerTeamResponse = z.infer<typeof AwardWinnerTeamResponseSchema>;

export const AwardWinnersAwardResponseSchema = z
	.object({
		name: AwardNameSchema.meta({ description: 'Award name configured in the room.' }),
		type: AwardTypeSchema.meta({ description: 'Award category.' }),
		winners: z.array(AwardWinnerTeamResponseSchema).meta({
			description: 'Winning teams in ranking order. Empty when this award has no winner.'
		})
	})
	.meta({ id: 'AwardWinnersAward' });
export type AwardWinnersAwardResponse = z.infer<typeof AwardWinnersAwardResponseSchema>;

/**
 * GET /api/v1/award-winners. `awards` is empty until winners are published,
 * and empty again after they are unpublished. `judgingStep` says which.
 */
export const AwardWinnersResponseSchema = z
	.object({
		eventName: EventNameSchema.meta({ description: 'Name of the event configured in this room.' }),
		division: DivisionIdSchema.nullable().meta({ description: 'RobotEvents division id, or null when no division is linked.' }),
		judgingStep: JudgingStepSchema.meta({
			description: 'Current judging workflow step. Award winners are public only when this is winners_released.'
		}),
		awards: z.array(AwardWinnersAwardResponseSchema).meta({
			description: 'Awards and winners in room display order. Empty until winners are published.'
		})
	})
	.meta({
		id: 'AwardWinners',
		description: 'Current award winners for a key with award_winners:read. awards is empty unless judgingStep is winners_released.'
	});
export type AwardWinnersResponse = z.infer<typeof AwardWinnersResponseSchema>;

const AccessAuthTokenSchema = AuthTokenSchema.nullable().meta({
	description: 'Join-link token. Null when access control is off. Present only while access control is on.'
});

export const AccessJudgeSchema = z
	.object({
		id: JudgeSchema.shape.id.meta({ description: 'Stable id of the judge.' }),
		name: JudgeSchema.shape.name.meta({ description: 'Name shown in the room.' }),
		authToken: AccessAuthTokenSchema
	})
	.meta({
		id: 'AccessJudge',
		description: 'A judge and the join-link token for that judge. The token is null when access control is off.'
	});
export type AccessJudge = z.infer<typeof AccessJudgeSchema>;

export const AccessResponseSchema = z
	.object({
		roomId: RoomIdSchema.meta({ description: 'Room id used in join links as `roomId`.' }),
		accessControlEnabled: z.boolean().meta({
			description: 'True when join links require an access token. False when anyone with the room id can join.'
		}),
		judgeAdvisor: z
			.object({
				authToken: AccessAuthTokenSchema
			})
			.meta({ description: 'Judge Advisor join-link token. Null when access control is off.' }),
		judges: z.array(AccessJudgeSchema).meta({ description: 'Judges currently in the room, with join-link tokens.' })
	})
	.meta({
		id: 'Access',
		description:
			'Room id and join-link tokens for the Judge Advisor and each judge. Tokens are returned only while access control is on. Clients build `/join?roomId=...` and add `&auth=...` only when a token is present.'
	});
export type AccessResponse = z.infer<typeof AccessResponseSchema>;

export const PatchAccessRequestSchema = z
	.object({
		accessControlEnabled: z.boolean().meta({
			description: 'True turns access control on and issues a new Judge Advisor token. False turns access control off.'
		})
	})
	.strict()
	.meta({
		id: 'PatchAccess',
		description:
			'Turns access control on or off. Turning it on issues a new Judge Advisor token and disconnects every connected client. Turning it off disconnects every connected client. A request that leaves the current setting unchanged does not rotate tokens or disconnect anyone.'
	});
export type PatchAccessRequest = z.infer<typeof PatchAccessRequestSchema>;

export const RotateAccessRequestSchema = z
	.union([
		z
			.object({
				target: z.literal('judge_advisor').meta({ description: 'Rotate the Judge Advisor join-link token.' })
			})
			.strict(),
		z
			.object({
				judgeId: JudgeSchema.shape.id.meta({ description: 'Id of the judge whose join-link token should be rotated.' })
			})
			.strict()
	])
	.meta({
		id: 'RotateAccess',
		description:
			'Rotates one join-link token. Send `{ "target": "judge_advisor" }` to rotate the Judge Advisor, or `{ "judgeId": "..." }` to rotate one judge. Rotation disconnects devices that were using the previous token. Access control must be on.'
	});
export type RotateAccessRequest = z.infer<typeof RotateAccessRequestSchema>;

export const AccessApiErrorSchema = z
	.object({
		error: z.enum(['invalid_request', 'access_control_disabled', 'unknown_judge']).meta({
			description:
				'invalid_request: the JSON body does not match the schema. access_control_disabled: rotation requires access control to be on. unknown_judge: judgeId is not a judge in this room.'
		})
	})
	.meta({ id: 'AccessApiError', description: 'Why an access write was rejected.' });
export type AccessApiError = z.infer<typeof AccessApiErrorSchema>;

/** One judge in `/api/v1/judges`. The access token is never included. */
export const ApiJudgeSchema = z
	.object({
		id: JudgeSchema.shape.id.meta({ description: 'Stable id of the judge.' }),
		name: JudgeSchema.shape.name.meta({ description: 'Name shown in the room. It cannot have leading or trailing spaces.' }),
		groupId: JudgeSchema.shape.groupId.meta({
			description: 'Id of an existing judge group. Create the group with POST /api/v1/judge-groups.'
		})
	})
	.meta({
		id: 'Judge',
		description: 'A judge in this room. Access tokens are never returned.'
	});
export type ApiJudge = z.infer<typeof ApiJudgeSchema>;

export const JudgesResponseSchema = z
	.object({
		judges: z.array(ApiJudgeSchema).meta({ description: 'Judges currently in the room.' })
	})
	.meta({
		id: 'Judges',
		description: 'Judge roster for a key with judges:read.'
	});
export type JudgesResponse = z.infer<typeof JudgesResponseSchema>;

export const RemoveJudgeRequestSchema = RemoveJudgeInputSchema.extend({
	judgeId: RemoveJudgeInputSchema.shape.judgeId.meta({ description: 'Id of the judge to remove.' })
}).meta({
	id: 'RemoveJudge',
	description: 'Identifies the judge to remove. Rubrics scored by that judge are deleted with the judge.'
});

export const JudgeListSchema = z.array(ApiJudgeSchema).meta({
	id: 'JudgeList',
	description: 'Complete judge roster. Judges omitted from this list are removed.'
});

export const JudgeApiErrorSchema = z
	.object({
		error: z.enum(['invalid_request', 'unknown_judge_group', 'too_many_judges']).meta({
			description:
				'invalid_request: the JSON body does not match the schema. unknown_judge_group: groupId is not a judge group in this room. too_many_judges: the room is limited to 100 judges.'
		})
	})
	.meta({ id: 'JudgeApiError', description: 'Why a judge write was rejected.' });
export type JudgeApiError = z.infer<typeof JudgeApiErrorSchema>;

/** A team as it appears on a judge group. `id` is the value used to reassign the team. */
export const JudgeGroupTeamSchema = z
	.object({
		id: TeamInfoSchema.shape.id.meta({ description: 'Stable id of the team. Use this id when reassigning the team.' }),
		number: TeamInfoSchema.shape.number.meta({ description: 'Team number shown in the room.' })
	})
	.meta({ id: 'JudgeGroupTeam', description: 'A team that can be assigned to a judge group.' });
export type JudgeGroupTeam = z.infer<typeof JudgeGroupTeamSchema>;

/** One judge group in GET /api/v1/judge-groups, including its judges and assigned teams. */
export const ApiJudgeGroupSchema = z
	.object({
		id: JudgeGroupSchema.shape.id.meta({ description: 'Stable id of the judge group.' }),
		name: JudgeGroupSchema.shape.name.meta({ description: 'Name shown in the room. It cannot have leading or trailing spaces.' }),
		assignedTeams: z.array(JudgeGroupTeamSchema).meta({ description: 'Teams assigned to this group, in assignment order.' }),
		judges: z.array(ApiJudgeSchema).meta({ description: 'Judges in this group. Access tokens are not included.' })
	})
	.meta({
		id: 'JudgeGroup',
		description: 'A judge group, the judges in it, and the teams assigned to it.'
	});
export type ApiJudgeGroup = z.infer<typeof ApiJudgeGroupSchema>;

export const JudgeGroupsResponseSchema = z
	.object({
		judgeGroups: z.array(ApiJudgeGroupSchema).meta({ description: 'Judge groups currently in the room.' }),
		unassignedTeams: z
			.array(JudgeGroupTeamSchema)
			.meta({ description: 'Teams that are not assigned to a judge group, in team-number order.' })
	})
	.meta({
		id: 'JudgeGroups',
		description: 'Judge groups for a key with judge_groups:read. Each group includes its judges and assigned teams.'
	});
export type JudgeGroupsResponse = z.infer<typeof JudgeGroupsResponseSchema>;

export const AddJudgeGroupRequestSchema = z
	.object({
		id: JudgeGroupSchema.shape.id.meta({
			description: "Id of the judge group. A new id creates a group. An existing id updates that group's name."
		}),
		name: JudgeGroupSchema.shape.name.meta({ description: 'Name shown in the room. It cannot have leading or trailing spaces.' })
	})
	.meta({
		id: 'UpdateJudgeGroup',
		description:
			'Creates an empty judge group, or updates the name of an existing one. Judges and team assignments stay on an existing group.'
	});

export const RemoveJudgeGroupRequestSchema = z
	.object({
		judgeGroupId: JudgeGroupSchema.shape.id.meta({ description: 'Id of the judge group to remove.' })
	})
	.meta({
		id: 'RemoveJudgeGroup',
		description:
			'Identifies the judge group to remove. Judges in the group are removed with it, and rubrics they scored are deleted with those judges.'
	});

export const ReassignJudgeGroupTeamsRequestSchema = z
	.array(
		ReassignTeamInputSchema.extend({
			teamId: ReassignTeamInputSchema.shape.teamId.meta({
				description: 'Id of the team to move. Use an id from the judge-groups response.'
			}),
			toJudgeGroupId: ReassignTeamInputSchema.shape.toJudgeGroupId.meta({
				description: 'Id of an existing judge group. This call does not create groups.'
			})
		})
	)
	.min(1)
	.meta({
		id: 'ReassignJudgeGroupTeams',
		description: 'Moves one or many teams onto judge groups that already exist. Teams may go to different groups.'
	});

export const JudgeGroupApiErrorSchema = z
	.object({
		error: z.enum(['invalid_request', 'unknown_judge_group', 'unknown_team', 'last_judge_group', 'too_many_judge_groups']).meta({
			description:
				'invalid_request: the JSON body does not match the schema. unknown_judge_group: the judge group is not in this room. unknown_team: the team is not in this room. last_judge_group: the room must keep at least one judge group. too_many_judge_groups: the room is limited to 20 judge groups.'
		})
	})
	.meta({ id: 'JudgeGroupApiError', description: 'Why a judge group write was rejected.' });
export type JudgeGroupApiError = z.infer<typeof JudgeGroupApiErrorSchema>;

/** Body for POST /api/v1/rooms/{roomId}/api-keys. `auth` is the join-link token, required only when access control is on. */
export const IssueApiKeyRequestSchema = z
	.object({
		name: z.string().trim().min(1).max(40).meta({ description: 'Name shown next to the key in the room.' }),
		scopes: z
			.array(ApiScopeSchema)
			.min(1)
			.meta({ description: 'Scopes to grant. A write scope does not include the matching read scope.' }),
		auth: z.string().optional().meta({ description: 'Judge Advisor auth token from the join link. Required when access control is on.' })
	})
	.meta({ id: 'IssueApiKeyRequest', description: 'Creates one room API key from a join link.' });
export type IssueApiKeyRequest = z.infer<typeof IssueApiKeyRequestSchema>;

export const IssuedApiKeySchema = z
	.object({
		token: z.string().meta({ description: 'Bearer secret. Shown only in this response.' }),
		key: z.object({
			id: z.string().meta({ description: 'SHA-256 of the key id. This is the revoke handle, not the secret.' }),
			name: z.string(),
			scopes: z.array(ApiScopeSchema),
			createdAt: z.number().meta({ description: 'Unix time in milliseconds when the key was created.' }),
			lastUsedAt: z.number().nullable()
		})
	})
	.meta({ id: 'IssuedApiKey', description: 'A newly created room API key. The token is not returned again.' });
export type IssuedApiKey = z.infer<typeof IssuedApiKeySchema>;

export const IssueApiKeyErrorSchema = z
	.object({
		error: z.enum(['invalid_request', 'too_many_api_keys']).meta({
			description: 'invalid_request: the JSON body does not match the schema. too_many_api_keys: the room already has 10 API keys.'
		})
	})
	.meta({ id: 'IssueApiKeyError', description: 'Why creating an API key from a join link was rejected.' });
export type IssueApiKeyError = z.infer<typeof IssueApiKeyErrorSchema>;

/** JWT compact form: base64url segments, `.` separators, and optional `=` padding. Empty clears the saved token. */
export const RobotEventsApiTokenSchema = z
	.string()
	.trim()
	.max(2048)
	.regex(/^[A-Za-z0-9._=-]*$/)
	.meta({
		description:
			"The room's private VEX Events API Token. JWT characters only, up to 2048 characters. An empty string removes the saved token so the room uses the server private token pool, or the client public token pool when the server has none."
	});

export const SetRobotEventsApiTokenRequestSchema = z
	.object({
		token: RobotEventsApiTokenSchema
	})
	.meta({
		id: 'SetRobotEventsApiToken',
		description: "Sets or clears this room's private VEX Events API Token. The token itself is never returned."
	});
export type SetRobotEventsApiTokenRequest = z.infer<typeof SetRobotEventsApiTokenRequestSchema>;

export const RobotEventsApiTokenStatusSchema = z
	.object({
		configured: z.boolean().meta({
			description: 'True when this room has its own VEX Events API Token. The token is never included.'
		})
	})
	.meta({
		id: 'RobotEventsApiTokenStatus',
		description: "Whether this room has a private VEX Events API Token. The token is never returned."
	});
export type RobotEventsApiTokenStatus = z.infer<typeof RobotEventsApiTokenStatusSchema>;

export const RobotEventsApiTokenApiErrorSchema = z
	.object({
		error: z.enum(['invalid_request']).meta({
			description: 'invalid_request: the JSON body does not match the schema.'
		})
	})
	.meta({ id: 'RobotEventsApiTokenApiError', description: 'Why setting the room VEX Events API Token was rejected.' });
export type RobotEventsApiTokenApiError = z.infer<typeof RobotEventsApiTokenApiErrorSchema>;
