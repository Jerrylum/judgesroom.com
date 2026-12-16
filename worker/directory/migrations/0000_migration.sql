CREATE TABLE `directory_backfill` (
	`id` text PRIMARY KEY NOT NULL,
	`cursor` text,
	`done` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`durable_object_id` text PRIMARY KEY NOT NULL,
	`room_id` text,
	`event_name` text NOT NULL,
	`program` text NOT NULL,
	`sku` text,
	`division_id` integer,
	`judge_count` integer NOT NULL,
	`team_count` integer NOT NULL,
	`created_at` integer,
	`updated_at` integer,
	`synced_at` integer NOT NULL
);
