CREATE TABLE drivers (
  room TEXT NOT NULL,
  token TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 4),
  state TEXT NOT NULL,
  seen INTEGER NOT NULL,
  PRIMARY KEY (room, token),
  UNIQUE(room, slot)
);
--> statement-breakpoint
CREATE INDEX drivers_seen ON drivers(seen);
