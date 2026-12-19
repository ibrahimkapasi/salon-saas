-- One database shared by every salon. Each row of `rec` carries its salon's number,
-- and the server takes that number from the sign-in, never from what the phone sends.
CREATE TABLE salons (
  id INTEGER PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0,      -- goes up by one for every record saved, so a phone can ask "what is new since 120?"
  started INTEGER NOT NULL,            -- first day of the free trial
  day INTEGER NOT NULL DEFAULT 0,      -- with `used`: how much this salon saved today
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE users (
  id TEXT PRIMARY KEY,                 -- Google's permanent id for the person, not the email
  email TEXT NOT NULL,
  salon INTEGER NOT NULL REFERENCES salons(id),
  created INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX users_salon ON users(salon);
CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,               -- only a fingerprint of the phone's key, so a leaked database cannot sign in
  user TEXT NOT NULL REFERENCES users(id),
  seen INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions(user);
CREATE TABLE rec (
  salon INTEGER NOT NULL REFERENCES salons(id),
  kind INTEGER NOT NULL,
  id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  u INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (salon, kind, id)
) WITHOUT ROWID;
CREATE INDEX rec_seq ON rec(salon, seq);
