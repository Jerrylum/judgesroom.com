CREATE TABLE `rooms` (
	`durable_object_id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`event_name` text NOT NULL,
	`program` text NOT NULL,
	`sku` text,
	`division_id` integer,
	`judge_count` integer NOT NULL,
	`team_count` integer NOT NULL,
	`created_at` integer NOT NULL
);
