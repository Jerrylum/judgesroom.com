import { z } from 'zod';

/** A Judges' Room stores at most this many judges. */
export const MAX_JUDGES_PER_ROOM = 100;

/** wrpc error code when a save would exceed MAX_JUDGES_PER_ROOM. */
export const TOO_MANY_JUDGES = 'TOO_MANY_JUDGES';

/** A Judges' Room stores at most this many judge groups. */
export const MAX_JUDGE_GROUPS_PER_ROOM = 20;

/** wrpc error code when a save would exceed MAX_JUDGE_GROUPS_PER_ROOM. */
export const TOO_MANY_JUDGE_GROUPS = 'TOO_MANY_JUDGE_GROUPS';

/** wrpc error code when a remove would leave the room with no judge group. */
export const LAST_JUDGE_GROUP = 'LAST_JUDGE_GROUP';

export const JudgingMethodSchema = z.enum(['walk_in', 'assigned']);
export type JudgingMethod = z.infer<typeof JudgingMethodSchema>;

export const JudgingStepSchema = z.enum(['beginning', 'award_deliberations', 'winners_released']);
export type JudgingStep = z.infer<typeof JudgingStepSchema>;

export const JudgeNameSchema = z
	.string()
	.nonempty()
	.max(100)
	.regex(/^\S.*\S$|^\S$/, { message: 'Judge name must not have leading or trailing whitespace' });

export const JudgeGroupNameSchema = z
	.string()
	.nonempty()
	.max(100)
	.regex(/^\S.*\S$|^\S$/, {
		message: 'Judge group name must not have leading or trailing whitespace'
	});

export const JudgeSchema = z.object({
	id: z.uuidv4(),
	name: JudgeNameSchema,
	groupId: z.uuidv4()
});

export type Judge = z.infer<typeof JudgeSchema>;

export const RemoveJudgeInputSchema = z.object({
	judgeId: z.uuidv4()
});
export type RemoveJudgeInput = z.infer<typeof RemoveJudgeInputSchema>;

export const JudgeGroupSchema = z.object({
	id: z.uuidv4(),
	name: JudgeGroupNameSchema,
	assignedTeams: z.array(z.uuidv4()) // Team IDs
});
export type JudgeGroup = z.infer<typeof JudgeGroupSchema>;

export const ReassignTeamInputSchema = z.object({
	teamId: z.uuidv4(),
	toJudgeGroupId: z.uuidv4()
});
export type ReassignTeamInput = z.infer<typeof ReassignTeamInputSchema>;

/** One save that places many teams, absent or present. */
export const RandomlyAssignTeamsInputSchema = z.object({
	assignments: z.array(ReassignTeamInputSchema).max(2000)
});
export type RandomlyAssignTeamsInput = z.infer<typeof RandomlyAssignTeamsInputSchema>;

export const RenameJudgeGroupInputSchema = z.object({
	id: z.uuidv4(),
	name: JudgeGroupNameSchema
});
export type RenameJudgeGroupInput = z.infer<typeof RenameJudgeGroupInputSchema>;

export const RemoveJudgeGroupInputSchema = z.object({
	judgeGroupId: z.uuidv4()
});
export type RemoveJudgeGroupInput = z.infer<typeof RemoveJudgeGroupInputSchema>;

/** Full snapshot of judge-group → ordered assigned team ids (after reassign). */
export const ReassignTeamsUpdateSchema = z.record(z.uuidv4(), z.array(z.uuidv4()));
export type ReassignTeamsUpdate = z.infer<typeof ReassignTeamsUpdateSchema>;
