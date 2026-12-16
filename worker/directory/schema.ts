import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Public room directory. Counts and names are the values captured at creation. */
export const rooms = sqliteTable('rooms', {
	durableObjectId: text('durable_object_id').primaryKey(),
	roomId: text('room_id').notNull(),
	eventName: text('event_name').notNull(),
	program: text('program').notNull(),
	sku: text('sku'),
	divisionId: integer('division_id'),
	judgeCount: integer('judge_count').notNull(),
	teamCount: integer('team_count').notNull(),
	createdAt: integer('created_at').notNull()
});
