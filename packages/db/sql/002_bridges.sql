CREATE TABLE IF NOT EXISTS bridges (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  anchor_book_id text NOT NULL REFERENCES books (id),
  target_book_id text NOT NULL REFERENCES books (id),
  axis text NOT NULL,
  phrases jsonb NOT NULL DEFAULT '[]'::jsonb,
  surprise real NOT NULL,
  looser boolean NOT NULL DEFAULT false,
  explanation text NOT NULL,
  explanation_source text NOT NULL,
  anchor_land text,
  target_land text,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS bridges_user_pair_uidx ON bridges (user_id, anchor_book_id, target_book_id);
CREATE INDEX IF NOT EXISTS bridges_user_status_idx ON bridges (user_id, status);
CREATE INDEX IF NOT EXISTS bridges_pair_idx ON bridges (anchor_book_id, target_book_id) WHERE explanation_source = 'model';
