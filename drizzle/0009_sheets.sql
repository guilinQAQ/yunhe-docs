CREATE TABLE `sheets` (
	`file_id` text PRIMARY KEY NOT NULL,
	`cols` integer DEFAULT 12 NOT NULL,
	`rows` integer DEFAULT 30 NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE `sheet_cells` (
	`file_id` text NOT NULL,
	`cell` text NOT NULL,
	`value` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`file_id`, `cell`),
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE INDEX `sheet_cells_file_idx` ON `sheet_cells` (`file_id`);
