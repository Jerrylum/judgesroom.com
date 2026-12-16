import { desc } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import type { StarterKit } from '@judgesroom.com/protocol/src/room';
import { rooms } from '../../directory/schema';
import type { RoomDirectoryListItem } from './list-item';

export type { RoomDirectoryListItem } from './list-item';

const directorySchema = { rooms };

export type RoomDirectoryRecord = typeof rooms.$inferInsert;
export type DirectoryDatabase = DrizzleD1Database<typeof directorySchema>;

const listedColumns = {
	durableObjectId: rooms.durableObjectId,
	roomId: rooms.roomId,
	eventName: rooms.eventName,
	program: rooms.program,
	sku: rooms.sku,
	divisionId: rooms.divisionId,
	judgeCount: rooms.judgeCount,
	teamCount: rooms.teamCount,
	createdAt: rooms.createdAt
};

export function directoryRecord(input: {
	durableObjectId: string;
	roomId: string;
	starterKit: StarterKit;
	createdAt: number;
}): RoomDirectoryRecord {
	const essential = input.starterKit.essentialData;
	return {
		durableObjectId: input.durableObjectId,
		roomId: input.roomId,
		eventName: essential.eventName,
		program: essential.program,
		sku: essential.robotEventsSku,
		divisionId: essential.divisionId,
		judgeCount: input.starterKit.judges.length,
		teamCount: input.starterKit.teamData.length,
		createdAt: input.createdAt
	};
}

export async function upsertRoom(db: DirectoryDatabase, record: RoomDirectoryRecord): Promise<void> {
	await db
		.insert(rooms)
		.values(record)
		.onConflictDoUpdate({
			target: rooms.durableObjectId,
			set: {
				roomId: record.roomId,
				eventName: record.eventName,
				program: record.program,
				sku: record.sku,
				divisionId: record.divisionId,
				judgeCount: record.judgeCount,
				teamCount: record.teamCount
			}
		});
}

export async function listDirectoryRooms(db: DirectoryDatabase): Promise<RoomDirectoryListItem[]> {
	return db.select(listedColumns).from(rooms).orderBy(desc(rooms.createdAt));
}

/** Write the directory row. A missing binding or a failed write does not undo the room. */
export async function publishNewRoom(directory: D1Database | undefined, record: RoomDirectoryRecord): Promise<void> {
	if (!directory) {
		return;
	}
	try {
		await upsertRoom(drizzle(directory, { schema: directorySchema }), record);
	} catch (error) {
		console.error(
			JSON.stringify({
				event: 'room_directory_publish_failed',
				roomId: record.roomId,
				message: error instanceof Error ? error.message : 'directory publish failed'
			})
		);
	}
}

