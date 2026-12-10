CREATE UNIQUE INDEX `files_active_name_idx` ON `files` (`workspace_id`,coalesce("parent_id", ''),"name" COLLATE NOCASE) WHERE "trashed" = 0;
