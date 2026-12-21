-- How the plant wants each task kind done, as a JSON object keyed by task kind: {"water": "gauge to opt, refill after min shows 2-3 days"}.
ALTER TABLE plants ADD COLUMN care TEXT NOT NULL DEFAULT '{}';
