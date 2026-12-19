-- Staff phones. They add entries without the owner's Google account and can never read the khata.
CREATE TABLE phones (
  id TEXT PRIMARY KEY,                 -- starts with c for a counter phone, p for one person's phone; written on each entry
  salon INTEGER NOT NULL REFERENCES salons(id),
  staff TEXT NOT NULL,                 -- whose phone it is; empty for a counter phone
  hash TEXT UNIQUE,                    -- fingerprint of the phone's key; empty until the QR is scanned
  code TEXT UNIQUE,                    -- fingerprint of the QR; emptied when it is used
  made INTEGER NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  day INTEGER NOT NULL DEFAULT 0,      -- with `used`: how many entries this phone added today
  used INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE INDEX phones_salon ON phones(salon);
