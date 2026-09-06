import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
fs.mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, "channelhub.db"));
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA foreign_keys = ON");

export function withTransaction<T>(fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

db.exec(`
CREATE TABLE IF NOT EXISTS media_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- type is validated in application code (see types.ts SourceType), not a CHECK constraint,
  -- so new source kinds (e.g. archive) don't require a table rebuild migration.
  type TEXT NOT NULL,
  base_url TEXT,
  token TEXT,
  root_path TEXT,
  scan_cron TEXT,
  last_scanned_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media_items (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES media_sources(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  genres TEXT,
  rating TEXT,
  year INTEGER,
  library_name TEXT,
  duration_ms INTEGER NOT NULL,
  stream_url TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('program','bumper')) DEFAULT 'program',
  series_title TEXT,
  season_number INTEGER,
  episode_number INTEGER,
  UNIQUE(source_id, external_id)
);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('manual','rule')) DEFAULT 'manual',
  -- sort_mode is validated in application code (see types.ts SortMode) rather than a CHECK
  -- constraint, so new modes (e.g. series_order) don't require a table rebuild migration.
  sort_mode TEXT NOT NULL DEFAULT 'sequential',
  rule_json TEXT,
  epoch_ms INTEGER NOT NULL,
  refresh_cron TEXT,
  bumper_source_id TEXT REFERENCES media_sources(id) ON DELETE SET NULL,
  bumper_every_n INTEGER,
  pad_to_slot INTEGER NOT NULL DEFAULT 0,
  -- 'bumpers': tile the bumper pool to fill a gap (old behavior). 'returning_soon': one
  -- synthetic "<Next Show> returns in MM:SS" clip sized to exactly fill the gap, ffmpeg-rendered
  -- live, no bumper clips required. 'both': tile bumpers, then use returning_soon for whatever
  -- remainder is too short for another bumper.
  filler_style TEXT NOT NULL DEFAULT 'bumpers',
  -- When set, programs longer than this many minutes are split into segments with a bumper
  -- break inserted between them (from bumper_source_id) — commercial breaks mid-show, not just
  -- between programs. NULL/0 disables it (a program plays straight through, the old behavior).
  mid_break_minutes INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_items (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_dayparts (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  days_mask INTEGER NOT NULL,
  start_minute INTEGER NOT NULL,
  end_minute INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('manual','rule')) DEFAULT 'manual',
  sort_mode TEXT NOT NULL DEFAULT 'sequential',
  rule_json TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS daypart_items (
  id TEXT PRIMARY KEY,
  daypart_id TEXT NOT NULL REFERENCES channel_dayparts(id) ON DELETE CASCADE,
  media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_hash TEXT,
  allowed_channel_ids TEXT, -- JSON array of channel ids, or NULL meaning "all channels"
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  file_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'recording', -- recording | complete | failed
  started_at INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_channel_items_channel ON channel_items(channel_id, position);
CREATE INDEX IF NOT EXISTS idx_media_items_source ON media_items(source_id);
CREATE INDEX IF NOT EXISTS idx_dayparts_channel ON channel_dayparts(channel_id, priority);
CREATE INDEX IF NOT EXISTS idx_daypart_items_daypart ON daypart_items(daypart_id, position);
CREATE INDEX IF NOT EXISTS idx_recordings_channel ON recordings(channel_id, started_at);
`);

// Idempotent migrations for columns added after the initial CREATE TABLE shipped.
function addColumnIfMissing(table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}
addColumnIfMissing("media_items", "item_type", "item_type TEXT NOT NULL CHECK (item_type IN ('program','bumper')) DEFAULT 'program'");
addColumnIfMissing("media_items", "series_title", "series_title TEXT");
addColumnIfMissing("media_items", "season_number", "season_number INTEGER");
addColumnIfMissing("media_items", "episode_number", "episode_number INTEGER");
addColumnIfMissing("channels", "bumper_source_id", "bumper_source_id TEXT REFERENCES media_sources(id) ON DELETE SET NULL");
addColumnIfMissing("channels", "bumper_every_n", "bumper_every_n INTEGER");
addColumnIfMissing("channels", "pad_to_slot", "pad_to_slot INTEGER NOT NULL DEFAULT 0");
addColumnIfMissing("channels", "filler_style", "filler_style TEXT NOT NULL DEFAULT 'bumpers'");
addColumnIfMissing("channels", "mid_break_minutes", "mid_break_minutes INTEGER");
addColumnIfMissing("media_sources", "scan_cron", "scan_cron TEXT");
addColumnIfMissing("media_sources", "last_scanned_at", "last_scanned_at INTEGER");
