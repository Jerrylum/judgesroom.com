import { z } from 'zod';
import { AwardNameSchema, AwardTypeSchema, GradeSchema, ProgramSchema } from './award';
import { DivisionIdSchema, EventGradeLevelSchema, EventNameSchema, RobotEventsEventIdSchema, RobotEventsSkuSchema } from './event';
import { JudgingMethodSchema, JudgingStepSchema } from './judging';
import { TeamInfoSchema } from './team';

/** Public event identity returned by GET /api/v1/event. */
export const EventResponseSchema = z
	.object({
		eventName: EventNameSchema.meta({ description: 'Name of the event configured in this room.' }),
		program: ProgramSchema.meta({ description: 'VEX Robotics competition program.' }),
		division: DivisionIdSchema.nullable().meta({ description: 'RobotEvents division id, or null when no division is linked.' }),
		eventGradeLevel: EventGradeLevelSchema.meta({ description: 'Grade-level configuration for this event.' }),
		judgingMethod: JudgingMethodSchema.meta({ description: 'How teams are assigned to judges.' }),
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
