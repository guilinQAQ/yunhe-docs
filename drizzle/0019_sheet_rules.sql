ALTER TABLE sheet_pages ADD COLUMN conditional TEXT NOT NULL DEFAULT '[]';
ALTER TABLE sheet_pages ADD COLUMN validations TEXT NOT NULL DEFAULT '[]';
