-- Release expansion only: run once in an authorized migration window, never on each business request.
BEGIN;
SET LOCAL lock_timeout='1500ms';
SET LOCAL statement_timeout='8000ms';
SELECT pg_advisory_xact_lock(1297041238);
CREATE TABLE IF NOT EXISTS registration_receipts(request_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),request_digest TEXT NOT NULL,created_at BIGINT NOT NULL);
ALTER TABLE comments ADD COLUMN IF NOT EXISTS client_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS comments_user_client_key ON comments(user_id,client_key);
COMMIT;
-- No sessions are removed. Do not downgrade/drop these structures on recovery.
