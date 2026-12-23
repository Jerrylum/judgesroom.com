import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { metadata } from '../db/schema';
import { directoryAudit, directoryBackfill, rooms } from '../../directory/schema';
import { applyBackfillPage, backfillCursorMatches, parseDurableObjectPage, parseListedBackfillApply } from './backfill';
import {
	DIRECTORY_LIST_NOT_UPDATED,
	destructionAuditPrevious,
	directoryListMirrorError,
	getDirectoryRoom,
	insertDirectoryAudit,
	listDirectoryAudits,
	listDirectoryRooms,
	mirrorDirectorySuspension,
	publicSettings,
	readBackfillState,
	readGlobalPolicy,
	readStoredPolicy,
	removeDirectoryRoom,
	roomPolicyAuditUpdate,
	RoomDirectory,
	setDirectoryDeleting,
	setDirectorySuspended,
	updateDirectoryAudit,
	upsertRoom,
	writeBackfillState,
	writeStoredPolicy,
	type DirectoryDatabase,
	type RoomDirectoryRecord
} from './directory';
import { RoomCreditBudget } from '../rate-limit';
import { createTestDatabase, InactiveDirectory } from '../test-utils';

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
	return { sqlite, db: drizzle(sqlite, { schema: { rooms, directoryBackfill } }) as unknown as DirectoryDatabase };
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

afterEach(() => {
	vi.restoreAllMocks();
});

describe('room directory', () => {
	it('keeps the original creation time when the same room is published again', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record({ createdAt: 1_000, eventName: 'First', syncedAt: 1_000 }));
		await upsertRoom(
			db,
			record({ createdAt: 9_000, eventName: 'Renamed', judgeCount: 4, teamCount: 6, updatedAt: 1_500, syncedAt: 2_000 })
		);

		const listed = await listDirectoryRooms(db);
		expect(listed).toEqual([
			{
				durableObjectId: 'abc',
				roomId: 'room-id-0000000001',
				eventName: 'Renamed',
				program: 'VIQRC',
				sku: null,
				divisionId: null,
				judgeCount: 4,
				teamCount: 6,
				suspended: false,
				deleting: false,
				createdAt: 1_000,
				updatedAt: 1_500,
				syncedAt: 2_000
			}
		]);
		sqlite.close();
	});

	it('lists a room that never joined with an empty room id and no private fields', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record({ durableObjectId: 'stored-only', roomId: null, eventName: 'Stored Event', createdAt: null }));

		const listed = await listDirectoryRooms(db);
		expect(listed[0]?.roomId).toBeNull();
		expect(listed[0]?.createdAt).toBeNull();
		expect(Object.keys(listed[0] ?? {}).sort()).toEqual(
			[
				'createdAt',
				'divisionId',
				'durableObjectId',
				'eventName',
				'judgeCount',
				'program',
				'roomId',
				'sku',
				'deleting',
				'suspended',
				'syncedAt',
				'teamCount',
				'updatedAt'
			].sort()
		);
		sqlite.close();
	});

	it('does not replace a known room id when a later sync has none', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record({ roomId: 'public-room-000001' }));
		await upsertRoom(db, record({ roomId: null, eventName: 'Renamed' }));

		const listed = await listDirectoryRooms(db);
		expect(listed[0]?.roomId).toBe('public-room-000001');
		expect(listed[0]?.eventName).toBe('Renamed');
		sqlite.close();
	});

	it('lists newer rooms first and returns only directory fields', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record({ durableObjectId: 'older', roomId: 'older-room-00000001', createdAt: 10 }));
		await upsertRoom(
			db,
			record({ durableObjectId: 'newer', roomId: 'newer-room-00000001', createdAt: 20, sku: 'RE-VIQRC-26-5463', divisionId: 1 })
		);

		const listed = await listDirectoryRooms(db);
		expect(listed.map((room) => room.durableObjectId)).toEqual(['newer', 'older']);
		expect(Object.keys(listed[0] ?? {}).sort()).toEqual(
			[
				'createdAt',
				'divisionId',
				'durableObjectId',
				'eventName',
				'judgeCount',
				'program',
				'roomId',
				'sku',
				'deleting',
				'suspended',
				'syncedAt',
				'teamCount',
				'updatedAt'
			].sort()
		);
		sqlite.close();
	});

	it('lists a suspended room from the directory and a later sync leaves that flag set', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record());
		await setDirectorySuspended(db, 'abc', true);
		await upsertRoom(db, record({ eventName: 'Renamed' }));

		const listed = await listDirectoryRooms(db);
		expect(listed[0]?.suspended).toBe(true);
		expect(listed[0]?.deleting).toBe(false);
		expect(listed[0]?.eventName).toBe('Renamed');
		sqlite.close();
	});

	it('keeps a deleting room marked while a later sync updates the event name', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record());
		await setDirectoryDeleting(db, 'abc', true);
		await upsertRoom(db, record({ eventName: 'Renamed' }));

		const listed = await listDirectoryRooms(db);
		expect(listed[0]?.deleting).toBe(true);
		expect(listed[0]?.eventName).toBe('Renamed');
		sqlite.close();
	});

	it('keeps the room suspended when the directory update fails', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const budget = new RoomCreditBudget('room-1', () => 1_000);
		expect(budget.applyPolicy({ action: 'suspend' }).ok).toBe(true);
		const db = {
			update() {
				throw new Error('directory down');
			}
		} as unknown as DirectoryDatabase;

		await expect(mirrorDirectorySuspension(db, 'abc', true)).resolves.toBe(false);
		expect(budget.isSuspended()).toBe(true);
		expect(error).toHaveBeenCalled();
	});

	it('reports a failed list update while the room stays resumed', () => {
		const budget = new RoomCreditBudget('room-1', () => 1_000);
		expect(budget.applyPolicy({ action: 'suspend' }).ok).toBe(true);
		expect(budget.applyPolicy({ action: 'resume' }).ok).toBe(true);
		expect(budget.isSuspended()).toBe(false);
		expect(directoryListMirrorError(false)).toBe(DIRECTORY_LIST_NOT_UPDATED);
		expect(directoryListMirrorError(true)).toBeNull();
	});

	it('records the operator and the public setting change', async () => {
		const { sqlite, db } = openDirectory();
		await insertDirectoryAudit(db, {
			at: 1_000,
			operator: 'ada@example.com',
			reason: 'notebook uploads are stuck',
			operation: 'suspend',
			durableObjectId: 'abc',
			previous: publicSettings({ suspended: false }),
			next: publicSettings({ suspended: true }),
			acknowledged: true
		});

		const [row] = await db.select().from(directoryAudit);
		expect(row?.operator).toBe('ada@example.com');
		expect(row?.reason).toBe('notebook uploads are stuck');
		expect(row?.acknowledged).toBe(true);
		expect(JSON.parse(row?.next ?? '')).toEqual({ suspended: true });
		expect(JSON.stringify(row)).not.toMatch(/token|judgeName|notes|photo/i);
		sqlite.close();
	});

	it('lists audit rows newest first', async () => {
		const { sqlite, db } = openDirectory();
		await insertDirectoryAudit(db, {
			at: 1_000,
			operator: 'ada@example.com',
			reason: 'first',
			operation: 'suspend',
			durableObjectId: 'abc',
			previous: null,
			next: null,
			acknowledged: true
		});
		await insertDirectoryAudit(db, {
			at: 2_000,
			operator: 'ada@example.com',
			reason: 'second',
			operation: 'resume',
			durableObjectId: 'abc',
			previous: null,
			next: null,
			acknowledged: true
		});
		const rows = await listDirectoryAudits(db);
		expect(rows.map((row) => row.reason)).toEqual(['second', 'first']);
		sqlite.close();
	});

	it('records the directory state that existed before destruction', () => {
		expect(JSON.parse(destructionAuditPrevious({ suspended: true, deleting: false }))).toEqual({
			suspended: true,
			deleting: false
		});
	});

	it('updates the same audit row when a room policy change succeeds or is rejected', async () => {
		const { sqlite, db } = openDirectory();
		const acceptedId = await insertDirectoryAudit(db, {
			at: 1,
			operator: 'local',
			reason: 'raise the cap',
			operation: 'budget',
			durableObjectId: 'abc',
			previous: null,
			next: null,
			acknowledged: false
		});
		const rejectedId = await insertDirectoryAudit(db, {
			at: 2,
			operator: 'local',
			reason: 'bad cap',
			operation: 'budget',
			durableObjectId: 'abc',
			previous: null,
			next: null,
			acknowledged: false
		});
		const before = { suspended: false, cap: 1_800_000, refill: 300_000, balance: 1_800_000 };
		await updateDirectoryAudit(
			db,
			acceptedId,
			roomPolicyAuditUpdate({ ok: true, before, after: { ...before, cap: 2_000_000 } })
		);
		await updateDirectoryAudit(db, rejectedId, roomPolicyAuditUpdate({ ok: false, error: 'invalid', before }));

		const rows = await db.select().from(directoryAudit);
		expect(rows).toHaveLength(2);
		expect(rows.find((row) => row.id === acceptedId)).toMatchObject({
			acknowledged: true,
			next: publicSettings({ suspended: false, cap: 2_000_000, refill: 300_000 })
		});
		expect(rows.find((row) => row.id === rejectedId)).toMatchObject({ acknowledged: false, next: null });
		sqlite.close();
	});

	it('treats a missing policy as allowed and a failed read as closed', async () => {
		const { sqlite, db } = openDirectory();
		expect(await readStoredPolicy(db)).toEqual({ roomCreation: true, photoUploads: true });
		await writeStoredPolicy(db, { roomCreation: false, photoUploads: true });
		expect(await readStoredPolicy(db)).toEqual({ roomCreation: false, photoUploads: true });
		sqlite.close();

		expect(await readGlobalPolicy(undefined)).toBe('open');
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const directory = {
			prepare() {
				throw new Error('directory down');
			}
		} as unknown as D1Database;
		await expect(readGlobalPolicy(directory)).resolves.toBe('closed');
		expect(error).toHaveBeenCalled();
	});

	it('does not write when the directory binding is absent', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		await new InactiveDirectory().sync();
		const room = createTestDatabase();
		await new RoomDirectory(room.db, undefined, 'abc').sync();
		room.cleanup();
		expect(error).not.toHaveBeenCalled();
	});

	it('publishes the live public fields and keeps the original creation time', async () => {
		const room = createTestDatabase();
		const { sqlite, db } = openDirectory();
		await room.db.insert(metadata).values({
			eventName: 'Harbor Event',
			program: 'VIQRC',
			eventGradeLevel: 'MS Only',
			judgingMethod: 'assigned',
			judgingStep: 'beginning'
		});
		const publisher = new RoomDirectory(room.db, db, 'do-1');

		await publisher.sync({ roomId: 'create-room-id', createdAt: 50 });
		publisher.setRoomId('stored-room-id');
		await publisher.sync();

		const listed = await listDirectoryRooms(db);
		expect(listed[0]).toMatchObject({
			durableObjectId: 'do-1',
			roomId: 'create-room-id',
			eventName: 'Harbor Event',
			program: 'VIQRC',
			judgeCount: 0,
			teamCount: 0,
			createdAt: 50
		});
		room.cleanup();
		sqlite.close();
	});

	it('uses the id learned at wake when create did not supply one', async () => {
		const room = createTestDatabase();
		const { sqlite, db } = openDirectory();
		await room.db.insert(metadata).values({
			eventName: 'Harbor Event',
			program: 'VIQRC',
			eventGradeLevel: 'MS Only',
			judgingMethod: 'assigned',
			judgingStep: 'beginning'
		});
		const publisher = new RoomDirectory(room.db, db, 'do-1');
		publisher.setRoomId('stored-room-id');

		await publisher.sync();

		const listed = await listDirectoryRooms(db);
		expect(listed[0]?.roomId).toBe('stored-room-id');
		room.cleanup();
		sqlite.close();
	});

	it('logs a failed directory write and does not throw', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const room = {
			select() {
				throw new Error('room read failed');
			}
		};

		await expect(new RoomDirectory(room as never, {} as DirectoryDatabase, 'abc').sync()).resolves.toBe(false);
		expect(error).toHaveBeenCalledTimes(1);
	});

	it('advances the stored cursor, skips empty objects, and does not repeat a finished import', async () => {
		const { sqlite, db } = openDirectory();
		const synced: string[] = [];
		const sync = async (durableObjectId: string) => {
			synced.push(durableObjectId);
			await upsertRoom(db, record({ durableObjectId, roomId: null, createdAt: null }));
			return true;
		};

		const first = await applyBackfillPage({
			state: await readBackfillState(db),
			page: {
				objects: [
					{ id: 'empty', hasStoredData: false },
					{ id: 'stored', hasStoredData: true }
				],
				nextCursor: 'page-2'
			},
			sync
		});
		await writeBackfillState(db, first.state);
		expect(first).toMatchObject({ read: 1, skipped: 1, state: { cursor: 'page-2', done: false } });
		expect(synced).toEqual(['stored']);

		const second = await applyBackfillPage({
			state: await readBackfillState(db),
			page: { objects: [{ id: 'stored', hasStoredData: true }], nextCursor: null },
			sync
		});
		await writeBackfillState(db, second.state);
		expect(second.state).toEqual({ cursor: null, done: true });

		const repeated = await applyBackfillPage({
			state: await readBackfillState(db),
			page: { objects: [{ id: 'another', hasStoredData: true }], nextCursor: null },
			sync
		});
		expect(repeated.read).toBe(0);
		expect(synced).toEqual(['stored', 'stored']);

		const rows = await listDirectoryRooms(db);
		expect(rows.filter((room) => room.durableObjectId === 'stored')).toHaveLength(1);

		const failed = await applyBackfillPage({
			state: { cursor: 'page-2', done: false },
			page: { objects: [{ id: 'missed', hasStoredData: true }], nextCursor: null },
			sync: async () => false
		});
		expect(failed).toMatchObject({ read: 0, failed: true, state: { cursor: 'page-2', done: false } });
		const retried = await applyBackfillPage({
			state: failed.state,
			page: { objects: [{ id: 'missed', hasStoredData: true }], nextCursor: null },
			sync: async (durableObjectId) => {
				synced.push(durableObjectId);
				return true;
			}
		});
		expect(retried).toMatchObject({ read: 1, failed: false, state: { cursor: null, done: true } });
		expect(synced).toEqual(['stored', 'stored', 'missed']);
		sqlite.close();
	});

	it('accepts a listed page larger than the requested limit and rejects a bad object id', () => {
		const stored = 'a'.repeat(64);
		expect(
			parseDurableObjectPage({
				objects: [{ id: stored, hasStoredData: true }],
				nextCursor: 'page-2'
			})
		).toEqual({ objects: [{ id: stored, hasStoredData: true }], nextCursor: 'page-2' });
		expect(parseDurableObjectPage({ objects: [{ id: '', hasStoredData: true }], nextCursor: null })).toBeNull();
		expect(parseDurableObjectPage({ objects: [{ id: 'stored', hasStoredData: true }], nextCursor: null })).toBeNull();
		expect(
			parseDurableObjectPage({
				objects: Array.from({ length: 6 }, (_, index) => ({ id: index.toString(16).padStart(64, '0'), hasStoredData: true })),
				nextCursor: null
			})
		).toEqual({
			objects: Array.from({ length: 6 }, (_, index) => ({ id: index.toString(16).padStart(64, '0'), hasStoredData: true })),
			nextCursor: null
		});
	});

	it('applies a listed page only for the cursor that listed it', () => {
		const stored = 'b'.repeat(64);
		expect(
			parseListedBackfillApply({
				cursor: 'page-2',
				page: { objects: [{ id: stored, hasStoredData: true }], nextCursor: 'page-3' }
			})
		).toEqual({
			cursor: 'page-2',
			page: { objects: [{ id: stored, hasStoredData: true }], nextCursor: 'page-3' }
		});
		expect(parseListedBackfillApply({ page: { objects: [], nextCursor: null } })).toBeNull();
		expect(backfillCursorMatches('page-2', 'page-2')).toBe(true);
		expect(backfillCursorMatches('page-3', 'page-2')).toBe(false);
		expect(backfillCursorMatches(null, null)).toBe(true);
	});
});
