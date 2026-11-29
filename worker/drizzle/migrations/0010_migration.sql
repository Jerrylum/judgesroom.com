CREATE TABLE `ApiKeys` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`scopes` text NOT NULL,
	`createdAt` integer NOT NULL,
	`lastUsedAt` integer
);
