-- results computed from a student's answers, kept until his next answer (D1 counts every row read)
CREATE TABLE IF NOT EXISTS user_cache (
  user_id INTEGER PRIMARY KEY,
  rev     INTEGER NOT NULL DEFAULT 0,   -- grows with every change of the student's answers, works or ratings; user_id 0 = the item bank
  stamp   TEXT,                         -- "rev.bank rev" the stored result belongs to
  at      INTEGER,
  data    TEXT
);
-- counting who has done an assignment used to scan all attempts and works for every assignment
CREATE INDEX IF NOT EXISTS attempts_assignment ON attempts(assignment_id, user_id);
CREATE INDEX IF NOT EXISTS submissions_assignment ON submissions(assignment_id, user_id);
CREATE INDEX IF NOT EXISTS submissions_attempt ON submissions(attempt_id);
