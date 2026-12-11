import { z } from 'zod';
import { AuthTokenSchema } from './access';
import { DivisionIdSchema, RobotEventsEventIdSchema } from './event';
import { RobotEventsResourceSchema } from './robotevents-cache';
import { RoomIdSchema } from './room-id';

const shared = {
	eventId: RobotEventsEventIdSchema.meta({ description: 'Numeric VEX Events event ID.' }),
	divisionId: DivisionIdSchema.meta({ description: 'Numeric division ID within the event.' }),
	resources: z
		.array(RobotEventsResourceSchema)
		.min(1)
		.meta({ description: 'One or more VEX Events resources to fetch: `teams`, `rankings`, `skills`, or `matches`.' })
};

/** `eventId`, `divisionId`, and `resources` sit outside the seal. Both auth methods send them. */
export const RobotEventsFetchRequestSchema = z.discriminatedUnion('authMethod', [
	z.object({
		...shared,
		authMethod: z.literal('seal').meta({ description: 'Use when the server is configured with a seal key.' }),
		sealToken: z.string().min(1).meta({
			description:
				"Encrypted, short-lived seal issued by the room in a refetch instruction (expires after 5 minutes). Carries the room ID and the room's optional VEX Events API Token; `eventId`, `divisionId`, and `resources` are sent separately in the body."
		})
	}),
	z.object({
		...shared,
		authMethod: z.literal('room').meta({ description: 'Use when the server has no seal key configured.' }),
		roomId: RoomIdSchema.meta({ description: "Judges' Room ID." }),
		authToken: AuthTokenSchema.optional().meta({
			description: 'Judge or Judge Advisor access token. Required when room access control is enabled; ignored when it is off.'
		})
	})
]);

export type RobotEventsFetchRequest = z.infer<typeof RobotEventsFetchRequestSchema>;
