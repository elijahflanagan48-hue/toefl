-- the teacher lets a student record one Speaking answer of a submitted work again (e.g. the question could not be heard)
CREATE TABLE IF NOT EXISTS redos (
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  part          INTEGER NOT NULL,       -- 0-based answer number
  created_at    INTEGER NOT NULL,
  done_at       INTEGER,                -- the new recording has replaced the old one
  PRIMARY KEY (submission_id, part)
);
