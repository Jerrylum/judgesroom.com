import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { directoryBackfill, rooms } from '../../directory/schema';
import { applyBackfillPage } from './backfill';
import {
	listDirectoryRooms,
	publishNewRoom,
	readBackfillState,
	RoomDirectory,
	upsertRoom,
	writeBackfillState,
	type DirectoryDatabase,
	type RoomDirectoryRecord
} from './directory';
import { InactiveDirectory } from '../test-utils';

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
				'syncedAt',
				'teamCount',
				'updatedAt'
			].sort()
		);
		sqlite.close();
	});

	it('does not write when the directory binding is absent', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		await publishNewRoom(undefined, record());
		await new InactiveDirectory().sync();
		expect(error).not.toHaveBeenCalled();
	});

	it('logs a failed directory write and does not throw', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const directory = {
			prepare() {
				throw new Error('directory unavailable');
			}
		} as unknown as D1Database;

		await expect(publishNewRoom(directory, record())).resolves.toBeUndefined();
		await expect(
			new RoomDirectory(async () => {
				throw new Error('directory unavailable');
			}).sync()
		).resolves.toBeUndefined();
		expect(error).toHaveBeenCalledTimes(2);
	});

	it('advances the stored cursor, skips empty objects, and does not repeat a finished import', async () => {
		const { sqlite, db } = openDirectory();
		const synced: string[] = [];
		const sync = async (durableObjectId: string) => {
			synced.push(durableObjectId);
			await upsertRoom(db, record({ durableObjectId, roomId: null, createdAt: null }));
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
		sqlite.close();
	});
});
