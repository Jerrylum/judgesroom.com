import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Public room directory. Private room data stays in the Durable Object. */
export const rooms = sqliteTable('rooms', {
	durableObjectId: text('durable_object_id').primaryKey(),
	/** Null when the room was stored but never joined, so its public id was not saved. */
	roomId: text('room_id'),
	eventName: text('event_name').notNull(),
	program: text('program').notNull(),
	sku: text('sku'),
	divisionId: integer('division_id'),
	judgeCount: integer('judge_count').notNull(),
	teamCount: integer('team_count').notNull(),
	/** Null for rooms that existed before the directory recorded a creation time. */
	createdAt: integer('created_at'),
	/** Last event-setup save. Null when that timestamp was not stored. */
	updatedAt: integer('updated_at'),
	syncedAt: integer('synced_at').notNull()
});

/** One row tracks a resumable import of existing Durable Objects. */
export const directoryBackfill = sqliteTable('directory_backfill', {
	id: text('id').primaryKey(),
	cursor: text('cursor'),
	done: integer('done', { mode: 'boolean' }).notNull().default(false)
});
