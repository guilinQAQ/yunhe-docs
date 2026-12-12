CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users(lower(email));
CREATE INDEX IF NOT EXISTS notifications_file_idx ON notifications(file_id);
CREATE INDEX IF NOT EXISTS notifications_comment_idx ON notifications(comment_id);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications(user_id, read_at);
CREATE INDEX IF NOT EXISTS pdf_jobs_file_idx ON pdf_jobs(file_id);
CREATE INDEX IF NOT EXISTS pdf_jobs_expires_idx ON pdf_jobs(expires_at);
CREATE INDEX IF NOT EXISTS files_workspace_trashed_updated_idx ON files(workspace_id, trashed, updated_at);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits(reset_at);
