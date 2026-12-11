-- Stored lands (PRD 5.3, 5.4): clusters of a reader's books that keep their name, picture and place between visits.
CREATE TABLE IF NOT EXISTS lands (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  kind text NOT NULL,
  name text NOT NULL,
  biome text NOT NULL,
  x real NOT NULL,
  y real NOT NULL,
  name_overridden boolean NOT NULL DEFAULT false,
  position_overridden boolean NOT NULL DEFAULT false,
  named_book_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lands_user_idx ON lands (user_id);

-- A book sits on at most one land per reader.
CREATE TABLE IF NOT EXISTS land_books (
  user_id text NOT NULL REFERENCES users (id),
  book_id text NOT NULL REFERENCES books (id),
  land_id text NOT NULL REFERENCES lands (id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS land_books_land_idx ON land_books (land_id);

-- What the lands were last built from, so they are only recomputed when the library or its vectors change.
CREATE TABLE IF NOT EXISTS atlases (
  user_id text PRIMARY KEY REFERENCES users (id),
  signature text NOT NULL,
  embedding_model text NOT NULL,
  changes jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE bridges ADD COLUMN IF NOT EXISTS anchor_land_id text REFERENCES lands (id) ON DELETE SET NULL;
ALTER TABLE bridges ADD COLUMN IF NOT EXISTS target_land_id text REFERENCES lands (id) ON DELETE SET NULL;
