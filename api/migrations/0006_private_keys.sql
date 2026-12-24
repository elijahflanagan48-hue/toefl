-- key for the encrypted content bundle (content/private/bundle.enc); read only by CI, never served by the API
CREATE TABLE IF NOT EXISTS private_keys (name TEXT PRIMARY KEY, v TEXT NOT NULL);
