import { count, desc, eq } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import type { DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import { directoryAudit, directoryBackfill, directoryPolicy, rooms } from '../../directory/schema';
import { judges, metadata, teams } from '../db/schema';
import type { GlobalPolicy, RoomPolicyResult } from './policy-types';
import type { DirectoryAuditRecord } from './audit-record';
import type { RoomDirectoryListItem } from './list-item';

export type { GlobalPolicy } from './policy-types';
export type { RoomDirectoryListItem } from './list-item';
export type { DirectoryAuditRecord } from './audit-record';

/** D1 binding accepted by drizzle, without naming the Worker global in files the web checker follows. */
type DirectoryBinding = Parameters<typeof drizzle>[0];

const directorySchema = { rooms, directoryBackfill, directoryPolicy, directoryAudit };
const globalPolicyId = 'global';

/** `open` is a missing binding. `closed` is a configured binding that could not be read. */
export type AdmissionPolicy = GlobalPolicy | 'open' | 'closed';

export type DirectoryAuditInput = {
	at: number;
	operator: string;
	reason: string;
	operation: string;
	durableObjectId: string | null;
	previous: string | null;
	next: string | null;
	acknowledged: boolean;
};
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
	suspended: rooms.suspended,
	deleting: rooms.deleting,
	createdAt: rooms.createdAt,
	updatedAt: rooms.updatedAt,
	syncedAt: rooms.syncedAt
};

export async function upsertRoom(db: DirectoryDatabase, record: RoomDirectoryRecord): Promise<void> {
	// suspended, deleting, and createdAt are not updated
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

/** Newest directory changes first. This reads the directory only. */
export async function listDirectoryAudits(db: DirectoryDatabase, limit = 200): Promise<DirectoryAuditRecord[]> {
	return db.select().from(directoryAudit).orderBy(desc(directoryAudit.id)).limit(limit);
}

export async function getDirectoryRoom(db: DirectoryDatabase, durableObjectId: string): Promise<RoomDirectoryListItem | null> {
	const [room] = await db.select(listedColumns).from(rooms).where(eq(rooms.durableObjectId, durableObjectId)).limit(1);
	return room ?? null;
}

/** Passed on the create path, before the socket has saved the public room id. */
export type RoomDirectorySyncOptions = {
	roomId?: string;
	createdAt?: number;
};

/** The room's directory collaborator. sync() reads the live public fields, never throws, and returns false when the write fails. */
export interface Directory {
	sync(options?: RoomDirectorySyncOptions): Promise<boolean>;
	photoUploadsAllowed(): Promise<boolean>;
}

/**
 * Reads this room's public fields and writes the directory row.
 * A missing directory binding does nothing. A failed read or write is logged and does not undo the room.
 */
export class RoomDirectory implements Directory {
	/** Public id from create or from wrpc-data at wake. A later value does not replace it. */
	private roomId: string | null = null;
	/** Audit id for the destroy callback that is about to start. Judge Advisor and retention leave it unset. */
	private destructionAuditId: number | null = null;

	constructor(
		private readonly room: DrizzleSqliteDODatabase,
		private readonly directory: DirectoryDatabase | undefined,
		private readonly durableObjectId: string
	) {}

	setRoomId(roomId: string): void {
		this.roomId ??= roomId;
	}

	holdDestructionAudit(auditId: number): void {
		this.destructionAuditId = auditId;
	}

	/** Copy the audit id for the wipe that is starting, then clear it for the next destroy. */
	takeDestructionAudit(): number | null {
		const auditId = this.destructionAuditId;
		this.destructionAuditId = null;
		return auditId;
	}

	async photoUploadsAllowed(): Promise<boolean> {
		if (!this.directory) {
			return true;
		}
		try {
			return (await readStoredPolicy(this.directory)).photoUploads;
		} catch (error) {
			logDirectoryFailure(error);
			return false;
		}
	}

	async markDeleting(): Promise<void> {
		if (!this.directory) {
			return;
		}
		try {
			await setDirectoryDeleting(this.directory, this.durableObjectId, true);
		} catch (error) {
			logDirectoryFailure(error);
		}
	}

	/** Remove the directory row. A missing binding does nothing. A failed delete leaves the row. */
	async remove(): Promise<boolean> {
		if (!this.directory) {
			return true;
		}
		try {
			await removeDirectoryRoom(this.directory, this.durableObjectId);
			return true;
		} catch (error) {
			logDirectoryFailure(error);
			return false;
		}
	}

	/** Mark one destruction audit. A missing directory binding does nothing. */
	async acknowledgeDestruction(auditId: number): Promise<void> {
		if (!this.directory) {
			return;
		}
		await acknowledgeDirectoryAudit(this.directory, auditId);
	}

	async sync(options?: RoomDirectorySyncOptions): Promise<boolean> {
		if (!this.directory) {
			return true;
		}
		try {
			const [meta] = await this.room
				.select({
					eventName: metadata.eventName,
					program: metadata.program,
					sku: metadata.robotEventsSku,
					divisionId: metadata.divisionId,
					updatedAt: metadata.updatedAt
				})
				.from(metadata)
				.limit(1);
			if (!meta) {
				return true;
			}
			const [judgeRow] = await this.room.select({ value: count() }).from(judges);
			const [teamRow] = await this.room.select({ value: count() }).from(teams);
			if (options?.roomId) {
				this.setRoomId(options.roomId);
			}
			await upsertRoom(this.directory, {
				durableObjectId: this.durableObjectId,
				roomId: this.roomId,
				eventName: meta.eventName,
				program: meta.program,
				sku: meta.sku,
				divisionId: meta.divisionId,
				judgeCount: judgeRow?.value ?? 0,
				teamCount: teamRow?.value ?? 0,
				createdAt: options?.createdAt ?? null,
				updatedAt: meta.updatedAt instanceof Date ? meta.updatedAt.getTime() : null,
				syncedAt: Date.now()
			});
			return true;
		} catch (error) {
			logDirectoryFailure(error);
			return false;
		}
	}
}

/** Build the collaborator for one Durable Object. A missing binding leaves every directory call idle. */
export function createRoomDirectory(
	room: DrizzleSqliteDODatabase,
	directory: DirectoryBinding | undefined,
	durableObjectId: string
): RoomDirectory {
	return new RoomDirectory(room, directory ? drizzle(directory, { schema: directorySchema }) : undefined, durableObjectId);
}

function logDirectoryFailure(error: unknown): void {
	console.error(
		JSON.stringify({
			event: 'room_directory_publish_failed',
			message: error instanceof Error ? error.message : 'directory publish failed'
		})
	);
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

export async function setDirectoryDeleting(db: DirectoryDatabase, durableObjectId: string, deleting: boolean): Promise<void> {
	await db.update(rooms).set({ deleting }).where(eq(rooms.durableObjectId, durableObjectId));
}

export async function removeDirectoryRoom(db: DirectoryDatabase, durableObjectId: string): Promise<void> {
	await db.delete(rooms).where(eq(rooms.durableObjectId, durableObjectId));
}

export async function setDirectorySuspended(db: DirectoryDatabase, durableObjectId: string, suspended: boolean): Promise<void> {
	await db.update(rooms).set({ suspended }).where(eq(rooms.durableObjectId, durableObjectId));
}

export const DIRECTORY_LIST_NOT_UPDATED = 'The room changed, but the list could not be updated';

/** The room change stands when the directory copy fails. The caller reports this message. */
export function directoryListMirrorError(mirrored: boolean): string | null {
	return mirrored ? null : DIRECTORY_LIST_NOT_UPDATED;
}

/** Update the list column. A failed write leaves the room policy as the room stored it. */
export async function mirrorDirectorySuspension(db: DirectoryDatabase, durableObjectId: string, suspended: boolean): Promise<boolean> {
	try {
		await setDirectorySuspended(db, durableObjectId, suspended);
		return true;
	} catch (error) {
		console.error(
			JSON.stringify({
				event: 'room_directory_publish_failed',
				message: error instanceof Error ? error.message : 'directory publish failed'
			})
		);
		return false;
	}
}

export async function readStoredPolicy(db: DirectoryDatabase): Promise<GlobalPolicy> {
	const [row] = await db.select().from(directoryPolicy).where(eq(directoryPolicy.id, globalPolicyId)).limit(1);
	if (!row) {
		return { roomCreation: true, photoUploads: true };
	}
	return { roomCreation: row.roomCreation, photoUploads: row.photoUploads };
}

export async function writeStoredPolicy(db: DirectoryDatabase, policy: GlobalPolicy): Promise<void> {
	await db
		.insert(directoryPolicy)
		.values({ id: globalPolicyId, roomCreation: policy.roomCreation, photoUploads: policy.photoUploads })
		.onConflictDoUpdate({
			target: directoryPolicy.id,
			set: { roomCreation: policy.roomCreation, photoUploads: policy.photoUploads }
		});
}

export async function writeGlobalPolicyWithAudit(db: DirectoryDatabase, policy: GlobalPolicy, audit: DirectoryAuditInput): Promise<void> {
	await db.batch([
		db
			.insert(directoryPolicy)
			.values({ id: globalPolicyId, roomCreation: policy.roomCreation, photoUploads: policy.photoUploads })
			.onConflictDoUpdate({
				target: directoryPolicy.id,
				set: { roomCreation: policy.roomCreation, photoUploads: policy.photoUploads }
			}),
		db.insert(directoryAudit).values(audit)
	]);
}

export async function readGlobalPolicy(directory: DirectoryBinding | undefined): Promise<AdmissionPolicy> {
	if (!directory) {
		return 'open';
	}
	try {
		return await readStoredPolicy(drizzle(directory, { schema: directorySchema }));
	} catch (error) {
		console.error(
			JSON.stringify({
				event: 'room_directory_publish_failed',
				message: error instanceof Error ? error.message : 'directory publish failed'
			})
		);
		return 'closed';
	}
}

export async function insertDirectoryAudit(db: DirectoryDatabase, row: DirectoryAuditInput): Promise<number> {
	const [inserted] = await db.insert(directoryAudit).values(row).returning({ id: directoryAudit.id });
	if (inserted?.id === undefined) {
		throw new Error('directory audit insert failed');
	}
	return inserted.id;
}

export async function acknowledgeDirectoryAudit(db: DirectoryDatabase, id: number): Promise<void> {
	await db.update(directoryAudit).set({ acknowledged: true }).where(eq(directoryAudit.id, id));
}

export function destructionAuditPrevious(room: { suspended: boolean; deleting: boolean }): string {
	return publicSettings({ suspended: room.suspended, deleting: room.deleting });
}

export function roomPolicyAuditUpdate(result: RoomPolicyResult): { previous: string; next: string | null; acknowledged: boolean } {
	const previous = publicSettings({ suspended: result.before.suspended, cap: result.before.cap, refill: result.before.refill });
	if (!result.ok) {
		return { previous, next: null, acknowledged: false };
	}
	return {
		previous,
		next: publicSettings({ suspended: result.after.suspended, cap: result.after.cap, refill: result.after.refill }),
		acknowledged: true
	};
}

export async function updateDirectoryAudit(
	db: DirectoryDatabase,
	id: number,
	patch: { previous: string; next: string | null; acknowledged: boolean }
): Promise<void> {
	await db.update(directoryAudit).set(patch).where(eq(directoryAudit.id, id));
}

export function publicSettings(settings: Record<string, boolean | number>): string {
	return JSON.stringify(settings);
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
