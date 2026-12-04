CREATE TABLE `workspace_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_json` text NOT NULL,
	`revision` integer NOT NULL
);
