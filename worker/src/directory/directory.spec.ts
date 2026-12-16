import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { StarterKit } from '@judgesroom.com/protocol/src/room';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rooms } from '../../directory/schema';
import {
	directoryRecord,
	listDirectoryRooms,
	publishNewRoom,
	upsertRoom,
	type DirectoryDatabase,
	type RoomDirectoryRecord
} from './directory';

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
	return { sqlite, db: drizzle(sqlite, { schema: { rooms } }) as unknown as DirectoryDatabase };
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
		...overrides
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('room directory', () => {
	it('keeps the original creation time when the same room is published again', async () => {
		const { sqlite, db } = openDirectory();
		await upsertRoom(db, record({ createdAt: 1_000, eventName: 'First' }));
		await upsertRoom(db, record({ createdAt: 9_000, eventName: 'Renamed', judgeCount: 4 }));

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
				teamCount: 2,
				createdAt: 1_000
			}
		]);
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
			['createdAt', 'divisionId', 'durableObjectId', 'eventName', 'judgeCount', 'program', 'roomId', 'sku', 'teamCount'].sort()
		);
		sqlite.close();
	});

	it('records the creation snapshot without auth tokens or roster names', () => {
		const starter = {
			essentialData: {
				eventName: 'Harbor Event',
				program: 'V5RC',
				robotEventsSku: 'RE-V5RC-26-1000',
				divisionId: 3
			},
			teamData: [{ id: 'team-1' }, { id: 'team-2' }],
			judges: [{ id: 'judge-1', name: 'Ada', authToken: 'secret-token' }]
		} as unknown as StarterKit;

		expect(directoryRecord({ durableObjectId: 'do', roomId: 'public-room-000001', starterKit: starter, createdAt: 50 })).toEqual({
			durableObjectId: 'do',
			roomId: 'public-room-000001',
			eventName: 'Harbor Event',
			program: 'V5RC',
			sku: 'RE-V5RC-26-1000',
			divisionId: 3,
			judgeCount: 1,
			teamCount: 2,
			createdAt: 50
		});
	});

	it('does not write when the directory binding is absent', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		await publishNewRoom(undefined, record());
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
		expect(error).toHaveBeenCalledOnce();
	});
});
