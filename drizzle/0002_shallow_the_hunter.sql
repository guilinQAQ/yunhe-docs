CREATE TABLE `document_presence` (
	`file_id` text NOT NULL,
	`user_id` text NOT NULL,
	`client_id` text NOT NULL,
	`last_seen` text NOT NULL,
	PRIMARY KEY(`file_id`, `user_id`, `client_id`),
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `document_presence_seen_idx` ON `document_presence` (`file_id`,`last_seen`);--> statement-breakpoint
CREATE TABLE `document_updates` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` text NOT NULL,
	`update_id` text NOT NULL,
	`payload` text NOT NULL,
	`author_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_updates_identity_idx` ON `document_updates` (`file_id`,`update_id`);--> statement-breakpoint
CREATE INDEX `document_updates_cursor_idx` ON `document_updates` (`file_id`,`seq`);