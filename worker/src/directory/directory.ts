import { desc, eq } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import { directoryBackfill, rooms } from '../../directory/schema';
import type { RoomDirectoryListItem } from './list-item';

export type { RoomDirectoryListItem } from './list-item';

const directorySchema = { rooms, directoryBackfill };
const backfillId = 'rooms';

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
	createdAt: rooms.createdAt,
	updatedAt: rooms.updatedAt,
	syncedAt: rooms.syncedAt
};

export async function upsertRoom(db: DirectoryDatabase, record: RoomDirectoryRecord): Promise<void> {
	await db
		.insert(rooms)
		.values(record)
		.onConflictDoUpdate({
			target: rooms.durableObjectId,
			set: {
				...(record.roomId != null ? { roomId: record.roomId } : {}),
				eventName: record.eventName,
				program: record.program,
				sku: record.sku,
				divisionId: record.divisionId,
				judgeCount: record.judgeCount,
				teamCount: record.teamCount,
				updatedAt: record.updatedAt,
				syncedAt: record.syncedAt
			}
		});
}

export async function listDirectoryRooms(db: DirectoryDatabase): Promise<RoomDirectoryListItem[]> {
	return db.select(listedColumns).from(rooms).orderBy(desc(rooms.createdAt));
}

export async function getDirectoryRoom(db: DirectoryDatabase, durableObjectId: string): Promise<RoomDirectoryListItem | null> {
	const [room] = await db.select(listedColumns).from(rooms).where(eq(rooms.durableObjectId, durableObjectId)).limit(1);
	return room ?? null;
}

/** The room's directory collaborator. sync() reads the live public fields and never throws. */
export interface Directory {
	sync(): Promise<void>;
}

/** Publish after a room save. A failed read or write is logged and does not undo the save. */
export class RoomDirectory implements Directory {
	constructor(private readonly publish: () => Promise<void>) {}

	async sync(): Promise<void> {
		try {
			await this.publish();
		} catch (error) {
			console.error(
				JSON.stringify({
					event: 'room_directory_publish_failed',
					message: error instanceof Error ? error.message : 'directory publish failed'
				})
			);
		}
	}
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

export type BackfillState = {
	cursor: string | null;
	done: boolean;
};

export async function readBackfillState(db: DirectoryDatabase): Promise<BackfillState> {
	const [row] = await db.select().from(directoryBackfill).where(eq(directoryBackfill.id, backfillId)).limit(1);
	if (!row) {
		return { cursor: null, done: false };
	}
	return { cursor: row.cursor ?? null, done: row.done };
}

export async function writeBackfillState(db: DirectoryDatabase, state: BackfillState): Promise<void> {
	await db
		.insert(directoryBackfill)
		.values({ id: backfillId, cursor: state.cursor, done: state.done })
		.onConflictDoUpdate({
			target: directoryBackfill.id,
			set: { cursor: state.cursor, done: state.done }
		});
}
