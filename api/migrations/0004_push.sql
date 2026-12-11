-- Web Push: one row per browser/device that turned notifications on. The endpoint identifies the device;
-- signing in as someone else on the same device moves the row to the new user.
CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  ua TEXT,
  created_at INTEGER NOT NULL,
  last_ok_at INTEGER,
  fails INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id);

-- deadline reminders already sent (one per assignment and student)
CREATE TABLE IF NOT EXISTS push_reminders (
  assignment_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (assignment_id, user_id)
);

-- the server's own VAPID key pair, created on first use (env VAPID_PUBLIC/VAPID_PRIVATE override it in local tests)
CREATE TABLE IF NOT EXISTS push_keys (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pub TEXT NOT NULL,
  d TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
