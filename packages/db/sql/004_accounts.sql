-- Accounts: a reader can put an email and password on the library this browser already holds, then sign in
-- from any other browser. Every file here is safe to run again.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uidx ON users (lower(email)) WHERE email IS NOT NULL;

-- One row per signed-in browser. Only a hash of the cookie's token is stored.
CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- When a reader started a book, next to the date they finished it.
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS date_started text;
