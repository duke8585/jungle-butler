CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE plants (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  name TEXT NOT NULL,
  species TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  kind TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('every_days', 'every_nth')),
  every_days INTEGER,
  every_nth INTEGER,
  of_task_id TEXT REFERENCES tasks(id),
  active_until TEXT,
  season_factor_override TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT,
  CHECK (
    (trigger = 'every_days' AND every_days > 0 AND every_nth IS NULL AND of_task_id IS NULL)
    OR (trigger = 'every_nth' AND every_nth > 0 AND of_task_id IS NOT NULL AND every_days IS NULL)
  )
);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  task_id TEXT REFERENCES tasks(id),
  kind TEXT NOT NULL CHECK (kind IN ('done', 'skip', 'snooze', 'note')),
  snooze_until TEXT,
  note TEXT,
  by_user TEXT NOT NULL,
  at TEXT NOT NULL,
  CHECK (kind = 'note' OR task_id IS NOT NULL),
  CHECK ((kind = 'snooze') = (snooze_until IS NOT NULL))
);

CREATE INDEX events_task_at ON events (task_id, at);
CREATE INDEX events_plant_at ON events (plant_id, at);

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  timezone TEXT NOT NULL,
  winter_months TEXT NOT NULL,
  factor_summer REAL NOT NULL,
  factor_winter REAL NOT NULL
);

INSERT INTO settings (id, timezone, winter_months, factor_summer, factor_winter) VALUES (1, 'UTC', '[10,11,12,1,2,3]', 1.0, 1.5);
