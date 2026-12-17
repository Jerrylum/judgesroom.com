import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import { directoryAudit, directoryBackfill, rooms } from '../../directory/schema';
import {
	getDirectoryRoom,
	insertDirectoryAudit,
	removeDirectoryRoom,
	RoomDirectory,
	setDirectoryDeleting,
	upsertRoom,
	type DirectoryDatabase,
	type RoomDirectoryRecord
} from './directory';
import { purgeDestroyedPhotos, refuseLiveDestruction, refusePolicyDuringDestruction, refuseRoomDestruction, refuseRoomPolicyChange, roomDestructionError, wipeDestroyedRoom } from './destroy';
import type { RoomDirectoryListItem } from './list-item';

const migrationsDir = fileURLToPath(new URL('../../directory/migrations', import.meta.url));

function openDirectory(): { sqlite: Database.Database; db: DirectoryDatabase } {
	const sqlite = new Database(':memory:');
	for (const file of readdirSync(migrationsDir)
		.filter((name) => name.endsWith('.sql'))
		.sort()) {
		const sql = readFileSync(join(migrationsDir, file), 'utf8');
		for (const statement of sql.split('--> statement-breakpoint')) {
			const trimmed = statement.trim();
			if (trimmed) {
				sqlite.exec(trimmed);
			}
		}
	}
	return { sqlite, db: drizzle(sqlite, { schema: { rooms, directoryBackfill, directoryAudit } }) as unknown as DirectoryDatabase };
}

function record(overrides: Partial<RoomDirectoryRecord> = {}): RoomDirectoryRecord {
	return {
		durableObjectId: 'abc',
		roomId: 'room-id-0000000001',
		eventName: 'Harbor Event',
		program: 'VIQRC',
		sku: null,
		divisionId: null,
		judgeCount: 1,
		teamCount: 2,
		createdAt: 1_000,
		updatedAt: null,
		syncedAt: 1_000,
		...overrides
	};
}

function listedRoom(overrides: Partial<RoomDirectoryListItem> = {}): RoomDirectoryListItem {
	return {
		durableObjectId: 'abc',
		roomId: 'room-id-0000000001',
		eventName: 'Harbor Event',
		program: 'VIQRC',
		sku: null,
		divisionId: null,
		judgeCount: 1,
		teamCount: 2,
		suspended: true,
		deleting: false,
		createdAt: 1_000,
		updatedAt: null,
		syncedAt: 1_000,
		...overrides
	};
}

describe('room destruction', () => {
	it('deletes photo objects and purges photo tags when the public room id is missing', async () => {
		const deleted: string[][] = [];
		const purged: string[][] = [];
		await purgeDestroyedPhotos({
			roomId: null,
			photoIds: ['photo-1', 'photo-2'],
			deletePhotos: async (ids) => {
				deleted.push(ids);
			},
			purgeTags: async (tags) => {
				purged.push(tags);
			}
		});

		expect(deleted).toEqual([['photo-1', 'photo-2']]);
		expect(purged).toEqual([['photo-photo-1', 'photo-photo-2']]);
	});

	it('keeps the directory row until storage deletion resolves, then removes it', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record());
		await setDirectoryDeleting(db, 'abc', true);
		let release: () => void = () => {};
		const deleteAll = new Promise<void>((resolve) => {
			release = resolve;
		});

		const wipe = wipeDestroyedRoom({
			wait: async () => {},
			deleteAll: () => deleteAll,
			removeDirectory: async () => {
				await removeDirectoryRoom(db, 'abc');
				return true;
			}
		});
		await Promise.resolve();

		expect(await getDirectoryRoom(db, 'abc')).toMatchObject({ deleting: true });
		release();
		await wipe;
		expect(await getDirectoryRoom(db, 'abc')).toBeNull();
		sqlite.close();
	});

	it('allows another destroy while deleting without suspension or a matching event', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record());
		await setDirectoryDeleting(db, 'abc', true);
		const room = await getDirectoryRoom(db, 'abc');
		expect(room?.suspended).toBe(false);
		expect(refuseRoomDestruction(room!, { eventName: 'wrong', syncedAt: 0 })).toBeNull();
		sqlite.close();
	});

	it('refuses an open stored room and accepts a deletion that has already started', () => {
		expect(refuseLiveDestruction({ storageExists: true, retry: false, suspended: false })).toBe('Suspend the room before destroying it');
		expect(refuseLiveDestruction({ storageExists: true, retry: false, suspended: true })).toBeNull();
		expect(refuseLiveDestruction({ storageExists: true, retry: true, suspended: false })).toBeNull();
		expect(refuseLiveDestruction({ storageExists: false, retry: false, suspended: false })).toBeNull();
	});

	it('rejects a policy change for a missing or deleting room, including after destruction has been accepted', () => {
		expect(refuseRoomPolicyChange(null)).toBe('This room is not in the directory');
		expect(refuseRoomPolicyChange(listedRoom({ deleting: true, suspended: true }))).toBe('This room is being deleted');
		expect(refuseRoomPolicyChange(listedRoom())).toBeNull();
		expect(refusePolicyDuringDestruction(true)).toBe('This room is being deleted');
		expect(refusePolicyDuringDestruction(false)).toBeNull();
	});

	it('rejects a blank reason, a different event, a stale sync time, and a room that is not suspended', () => {
		const room = listedRoom();
		const confirmed = { reason: 'notebook uploads are stuck', eventName: room.eventName, syncedAt: room.syncedAt };
		expect(roomDestructionError(room, { ...confirmed, reason: '   ' })).toBe('A reason is required');
		expect(roomDestructionError({ ...room, suspended: false }, confirmed)).toBe('Suspend the room before destroying it');
		expect(roomDestructionError(room, { ...confirmed, eventName: 'Other Event' })).toBe('Type the event name to confirm');
		expect(roomDestructionError(room, { ...confirmed, syncedAt: room.syncedAt + 1 })).toBe(
			'This room changed. Reload and confirm the current event'
		);
		expect(roomDestructionError(room, { ...confirmed, eventName: `  ${room.eventName}  ` })).toBeNull();
		expect(refuseRoomDestruction({ ...room, deleting: true, suspended: false }, { eventName: 'wrong', syncedAt: 0 })).toBeNull();
	});

	it('keeps judge advisor destroy and retention on the shared destroy callback', () => {
		const handshake = readFileSync(fileURLToPath(new URL('../routes/handshake.ts', import.meta.url)), 'utf8');
		const worker = readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8');
		expect(handshake).toContain('ctx.network.destroy()');
		expect(worker).toMatch(/decision\.action === 'destroy'[\s\S]*?this\.network\.destroy\(\)/);
		expect(worker).toMatch(/async destroyRoom[\s\S]*?sqliteRoomWasInitialized\(this\.storage\.sql\)[\s\S]*?this\.network\.destroy\(\)/);
	});

	it('leaves the directory row when storage deletion finishes but the directory delete fails', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record());
		await setDirectoryDeleting(db, 'abc', true);
		await expect(
			wipeDestroyedRoom({
				wait: async () => {},
				deleteAll: async () => {},
				removeDirectory: async () => false
			})
		).rejects.toThrow('directory delete failed');
		expect(await getDirectoryRoom(db, 'abc')).toMatchObject({ deleting: true });
		sqlite.close();
	});

	it('acknowledges each overlapping wipe with the audit id it captured', async () => {
		const { sqlite, db } = openDirectory();
		const room = new RoomDirectory({} as never, db, 'abc');
		const firstAuditId = await insertDirectoryAudit(db, {
			at: 1,
			operator: 'local',
			reason: 'first',
			operation: 'destroy',
			durableObjectId: 'abc',
			previous: null,
			next: null,
			acknowledged: false
		});
		const secondAuditId = await insertDirectoryAudit(db, {
			at: 2,
			operator: 'local',
			reason: 'second',
			operation: 'destroy',
			durableObjectId: 'abc',
			previous: null,
			next: null,
			acknowledged: false
		});
		let release: () => void = () => {};
		const deleteAll = new Promise<void>((resolve) => {
			release = resolve;
		});
		room.holdDestructionAudit(firstAuditId);
		const firstAudit = room.takeDestructionAudit();
		room.holdDestructionAudit(secondAuditId);
		const secondAudit = room.takeDestructionAudit();
		expect(firstAudit).toBe(firstAuditId);
		expect(secondAudit).toBe(secondAuditId);
		if (firstAudit === null || secondAudit === null) {
			throw new Error('expected a held destruction audit');
		}

		const firstWipe = wipeDestroyedRoom({
			wait: async () => {},
			deleteAll: () => deleteAll,
			removeDirectory: async () => true
		}).then(() => room.acknowledgeDestruction(firstAudit));
		await room.acknowledgeDestruction(secondAudit);
		release();
		await firstWipe;

		const rows = await db.select().from(directoryAudit);
		expect(rows.find((row) => row.id === firstAuditId)?.acknowledged).toBe(true);
		expect(rows.find((row) => row.id === secondAuditId)?.acknowledged).toBe(true);
		sqlite.close();
	});
});
