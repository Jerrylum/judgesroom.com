import { z } from 'zod';
import { AuthTokenSchema } from './access';
import { DivisionIdSchema, RobotEventsEventIdSchema } from './event';
import { RobotEventsResourceSchema } from './robotevents-insight';
import { RoomIdSchema } from './room-id';

const shared = {
	eventId: RobotEventsEventIdSchema,
	divisionId: DivisionIdSchema,
	resources: z.array(RobotEventsResourceSchema).min(1)
};

/** `eventId`, `divisionId`, and `resources` sit outside the seal. Both auth methods send them. */
export const RobotEventsFetchRequestSchema = z.discriminatedUnion('authMethod', [
	z.object({
		...shared,
		authMethod: z.literal('seal'),
		sealToken: z.string().min(1)
	}),
	z.object({
		...shared,
		authMethod: z.literal('room'),
		roomId: RoomIdSchema,
		authToken: AuthTokenSchema.optional()
	})
]);

export type RobotEventsFetchRequest = z.infer<typeof RobotEventsFetchRequestSchema>;
