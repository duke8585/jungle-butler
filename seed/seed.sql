-- Demo household for local development. Safe to run again: fixed ids and INSERT OR IGNORE.

UPDATE settings SET timezone = 'Europe/Berlin' WHERE id = 1;

INSERT OR IGNORE INTO rooms (id, name, position, created_at) VALUES
  ('room-kitchen', 'Kitchen', 1, '2026-01-01T00:00:00.000Z'),
  ('room-bathroom', 'Bathroom', 2, '2026-01-01T00:00:00.000Z'),
  ('room-hallway', 'Hallway', 3, '2026-01-01T00:00:00.000Z'),
  ('room-bedroom', 'Bedroom', 4, '2026-01-01T00:00:00.000Z'),
  ('room-living-room', 'Living room', 5, '2026-01-01T00:00:00.000Z'),
  ('room-office', 'Office', 6, '2026-01-01T00:00:00.000Z');

INSERT OR IGNORE INTO plants (id, room_id, name, created_at) VALUES
  ('plant-basil', 'room-kitchen', 'Basil', '2026-01-01T00:00:00.000Z'),
  ('plant-boston-fern', 'room-bathroom', 'Boston fern', '2026-01-01T00:00:00.000Z'),
  ('plant-snake-plant', 'room-hallway', 'Snake plant', '2026-01-01T00:00:00.000Z'),
  ('plant-peace-lily', 'room-bedroom', 'Peace lily', '2026-01-01T00:00:00.000Z'),
  ('plant-monstera', 'room-living-room', 'Monstera', '2026-01-01T00:00:00.000Z'),
  ('plant-zz-plant', 'room-office', 'ZZ plant', '2026-01-01T00:00:00.000Z');

INSERT OR IGNORE INTO tasks (id, plant_id, kind, trigger, every_days, every_nth, of_task_id, created_at) VALUES
  ('task-basil-water', 'plant-basil', 'water', 'every_days', 3, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('task-boston-fern-water', 'plant-boston-fern', 'water', 'every_days', 4, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('task-snake-plant-water', 'plant-snake-plant', 'water', 'every_days', 14, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('task-peace-lily-water', 'plant-peace-lily', 'water', 'every_days', 7, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('task-monstera-water', 'plant-monstera', 'water', 'every_days', 7, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('task-zz-plant-water', 'plant-zz-plant', 'water', 'every_days', 14, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('task-monstera-fertilize', 'plant-monstera', 'fertilize', 'every_nth', NULL, 3, 'task-monstera-water', '2026-01-01T00:00:00.000Z');
