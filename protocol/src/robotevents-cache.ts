import { z } from 'zod';
import { GradeSchema } from './award';

/** Opening a tab reuses a copy younger than this. Refresh ignores it. */
export const ROBOT_EVENTS_CACHE_FRESH_MS = 60_000;
/** A download that never reports back is idle again after this. */
export const ROBOT_EVENTS_CACHE_FETCH_MS = 30_000;

/** Remaining lease time from the room clock. Browsers wait this duration locally. */
export function robotEventsFetchRemainingMs(fetchingStarted: number, now: number): number {
	if (fetchingStarted <= 0) return 0;
	return Math.max(0, ROBOT_EVENTS_CACHE_FETCH_MS - (now - fetchingStarted));
}

export const RobotEventsResourceSchema = z.enum(['teams', 'rankings', 'skills', 'matches']);
export type RobotEventsResource = z.infer<typeof RobotEventsResourceSchema>;

export const EXCELLENCE_ROBOT_EVENTS_RESOURCES = ['teams', 'rankings', 'skills'] as const satisfies readonly RobotEventsResource[];
export const ATTENDANCE_ROBOT_EVENTS_RESOURCES = ['rankings'] as const satisfies readonly RobotEventsResource[];
export const TEAM_SCHEDULE_ROBOT_EVENTS_RESOURCES = ['matches'] as const satisfies readonly RobotEventsResource[];

export function robotEventsCacheTopic(resource: RobotEventsResource): string {
	return `robotEventsCache:${resource}`;
}

export const RobotEventsTeamSchema = z.object({
	number: z.string().max(10),
	grade: GradeSchema.nullable()
});

export const RobotEventsRankingSchema = z.object({
	teamNumber: z.string().max(10),
	divisionId: z.number(),
	rank: z.number()
});

export const RobotEventsSkillsSchema = z.object({
	teamNumber: z.string().max(10),
	rank: z.number(),
	driverScore: z.number(),
	programmingScore: z.number(),
	overallScore: z.number()
});

export type RobotEventsTeam = z.infer<typeof RobotEventsTeamSchema>;
export type RobotEventsRanking = z.infer<typeof RobotEventsRankingSchema>;
export type RobotEventsSkills = z.infer<typeof RobotEventsSkillsSchema>;

export const RobotEventsMatchSchema = z.object({
	id: z.number().int(),
	name: z.string().max(80),
	scheduled: z.string().max(40),
	field: z.string().max(40),
	started: z.string().max(40),
	teamNumbers: z.array(z.object({ number: z.string().max(10), color: z.enum(['red', 'blue']) })).max(16)
});

export type RobotEventsMatch = z.infer<typeof RobotEventsMatchSchema>;

export const RobotEventsCachePayloadSchema = z.object({
	teams: z.array(RobotEventsTeamSchema),
	rankings: z.array(RobotEventsRankingSchema),
	skills: z.array(RobotEventsSkillsSchema),
	matches: z.array(RobotEventsMatchSchema)
});

export type RobotEventsCachePayload = z.infer<typeof RobotEventsCachePayloadSchema>;

const payloadSchemaByResource = {
	teams: z.array(RobotEventsTeamSchema),
	rankings: z.array(RobotEventsRankingSchema),
	skills: z.array(RobotEventsSkillsSchema),
	matches: z.array(RobotEventsMatchSchema)
} as const;

export function parseRobotEventsResourcePayload<T extends RobotEventsResource>(resource: T, payload: unknown) {
	return payloadSchemaByResource[resource].safeParse(payload);
}

export const SubscribeRobotEventsCacheInputSchema = z.object({
	resources: z.array(RobotEventsResourceSchema).min(1),
	refresh: z.boolean()
});

export const UnsubscribeRobotEventsCacheInputSchema = z.object({
	resources: z.array(RobotEventsResourceSchema).min(1)
});

export const RobotEventsResourceStatusSchema = z.object({
	resource: RobotEventsResourceSchema,
	state: z.enum(['HIT', 'MISSED']),
	payload: z.unknown().optional(),
	fetchedAt: z.number().optional(),
	fetchingStarted: z.number().optional(),
	/** Remaining lease time in milliseconds, measured on the room clock. */
	fetchingRemainingMs: z.number().optional(),
	requireRefetch: z.boolean(),
	/** Present when the room claimed a lease and then could not start the server download. */
	fetchFailed: z.boolean().optional()
});

export type RobotEventsResourceStatus = z.infer<typeof RobotEventsResourceStatusSchema>;

/** Present when the browser that owns a refetch should download with its public token pool. */
export const RobotEventsRefetchInstructionSchema = z.object({
	method: z.literal('client')
});

export type RobotEventsRefetchInstruction = z.infer<typeof RobotEventsRefetchInstructionSchema>;

export const SubscribeRobotEventsCacheResultSchema = z.object({
	resources: z.array(RobotEventsResourceStatusSchema),
	/** Present when at least one resource has `requireRefetch`. */
	refetch: RobotEventsRefetchInstructionSchema.optional()
});

export type SubscribeRobotEventsCacheResult = z.infer<typeof SubscribeRobotEventsCacheResultSchema>;

export const ProvideRobotEventsCacheInputSchema = z.discriminatedUnion('state', [
	z.object({
		state: z.literal('RESULT'),
		teams: z.array(RobotEventsTeamSchema).optional(),
		rankings: z.array(RobotEventsRankingSchema).optional(),
		skills: z.array(RobotEventsSkillsSchema).optional(),
		matches: z.array(RobotEventsMatchSchema).optional()
	}),
	z.object({
		state: z.literal('FETCH_FAILED'),
		resources: z.array(RobotEventsResourceSchema).min(1)
	})
]);

export type ProvideRobotEventsCacheInput = z.infer<typeof ProvideRobotEventsCacheInputSchema>;

export const RobotEventsCacheUpdateSchema = z.discriminatedUnion('state', [
	z.object({
		state: z.literal('FETCHING'),
		resource: RobotEventsResourceSchema,
		fetchingStarted: z.number(),
		fetchingRemainingMs: z.number().optional(),
		payload: z.unknown().optional(),
		fetchedAt: z.number().optional()
	}),
	z.object({
		state: z.literal('RESULT'),
		resource: RobotEventsResourceSchema,
		payload: z.unknown(),
		fetchedAt: z.number()
	}),
	z.object({
		state: z.literal('FETCH_FAILED'),
		resource: RobotEventsResourceSchema
	})
]);

export type RobotEventsCacheUpdate = z.infer<typeof RobotEventsCacheUpdateSchema>;
