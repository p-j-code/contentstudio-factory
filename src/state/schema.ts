// The SQLite schema. SQLite holds the truth about every piece; Redis only holds jobs and can be
// lost and rebuilt from here (see src/queues/recovery.ts).
import type Database from "better-sqlite3";

const TABLES = `
CREATE TABLE IF NOT EXISTS pieces (
  id               TEXT PRIMARY KEY,
  content_id       TEXT NOT NULL UNIQUE,
  cta_token        TEXT NOT NULL,
  brand_id         TEXT NOT NULL,
  format           TEXT NOT NULL,
  topic            TEXT NOT NULL,
  autonomy         TEXT NOT NULL,
  series_id        TEXT,
  idea_id          TEXT,
  post_at          TEXT,
  publish_json     TEXT,
  status           TEXT NOT NULL,
  current_step     TEXT NOT NULL,
  brief_json       TEXT NOT NULL,
  content_json     TEXT,
  assets_json      TEXT,
  audio_json       TEXT,
  thumbnail        TEXT,
  captions_json    TEXT,
  qa_json          TEXT,
  outputs_json     TEXT,
  shipped_zip      TEXT,
  ai_usage_json    TEXT,
  error            TEXT,
  auto_retry_count INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pieces_status ON pieces(status, updated_at);
CREATE INDEX IF NOT EXISTS pieces_series ON pieces(series_id);

-- Last line of defence: a piece can only be marked as posted once its folder has been handed over.
CREATE TRIGGER IF NOT EXISTS posted_needs_handoff
BEFORE UPDATE OF status ON pieces
WHEN NEW.status = 'posted' AND NEW.shipped_zip IS NULL
BEGIN
  SELECT RAISE(ABORT, 'a piece cannot be posted before it was handed over');
END;

CREATE TABLE IF NOT EXISTS ideas (
  id         TEXT PRIMARY KEY,
  brand_id   TEXT NOT NULL,
  batch_id   TEXT NOT NULL,
  topic      TEXT NOT NULL,
  pillar     TEXT,
  angle      TEXT,
  format     TEXT NOT NULL,
  hook_score INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ideas_recent ON ideas(brand_id, created_at);

CREATE TABLE IF NOT EXISTS series (
  id                      TEXT PRIMARY KEY,
  brand_id                TEXT NOT NULL,
  name                    TEXT NOT NULL,
  pillar                  TEXT NOT NULL,
  cadence                 TEXT NOT NULL,
  format_plan_json        TEXT NOT NULL,
  topic_source            TEXT NOT NULL,
  topic_list_json         TEXT NOT NULL DEFAULT '[]',
  topic_mode              TEXT NOT NULL,
  autonomy                TEXT NOT NULL,
  post_hour_ist           INTEGER NOT NULL,
  generation_lead_minutes INTEGER NOT NULL DEFAULT 0,
  used_topics_json        TEXT NOT NULL DEFAULT '[]',
  run_count               INTEGER NOT NULL DEFAULT 0,
  paused                  INTEGER NOT NULL DEFAULT 0,
  next_run_at             TEXT,
  created_at              TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_health (
  capability TEXT NOT NULL,
  key_id     TEXT NOT NULL,
  provider   TEXT NOT NULL,
  retry_at   INTEGER,
  reason     TEXT,
  PRIMARY KEY (capability, key_id)
);

-- One row per Idempotency-Key, written together with the effect of the request. It lets a caller
-- repeat a request after a timeout without making the same post twice.
CREATE TABLE IF NOT EXISTS control_requests (
  key           TEXT PRIMARY KEY,
  scope         TEXT NOT NULL,
  body_hash     TEXT NOT NULL,
  status_code   INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
`;

/** Safe to run more than once. */
export function createSchema(db: Database.Database): void {
  db.exec(TABLES);
}
