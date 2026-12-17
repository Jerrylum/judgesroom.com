CREATE TABLE `directory_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`operator` text NOT NULL,
	`reason` text NOT NULL,
	`operation` text NOT NULL,
	`durable_object_id` text,
	`previous` text,
	`next` text,
	`acknowledged` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `directory_backfill` (
	`id` text PRIMARY KEY NOT NULL,
	`cursor` text,
	`done` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `directory_policy` (
	`id` text PRIMARY KEY NOT NULL,
	`room_creation` integer DEFAULT true NOT NULL,
	`photo_uploads` integer DEFAULT true NOT NULL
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
	`suspended` integer DEFAULT false NOT NULL,
	`deleting` integer DEFAULT false NOT NULL,
	`created_at` integer,
	`updated_at` integer,
	`synced_at` integer NOT NULL
);
