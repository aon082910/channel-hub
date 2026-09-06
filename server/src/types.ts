export type SourceType = "plex" | "jellyfin" | "emby" | "local" | "archive";

export interface MediaSource {
  id: string;
  name: string;
  type: SourceType;
  base_url: string | null;
  token: string | null;
  root_path: string | null;
  scan_cron: string | null;
  last_scanned_at: number | null;
  created_at: number;
}

export type ItemType = "program" | "bumper";

export interface MediaItem {
  id: string;
  source_id: string;
  external_id: string;
  title: string;
  summary: string | null;
  genres: string | null; // comma-separated
  rating: string | null;
  year: number | null;
  library_name: string | null;
  duration_ms: number;
  stream_url: string;
  added_at: number;
  item_type: ItemType;
  series_title: string | null;
  season_number: number | null;
  episode_number: number | null;
}

export type SortMode = "sequential" | "shuffle" | "round_robin" | "series_order";
export type ChannelMode = "manual" | "rule";
export type FillerStyle = "bumpers" | "returning_soon" | "both";

// Ordered from least to most restrictive. Used by ChannelRule.maxRating to cap content.
export const RATING_SCALE = ["G", "TV-Y", "TV-Y7", "TV-G", "PG", "TV-PG", "PG-13", "TV-14", "R", "NC-17", "TV-MA"];

export interface ChannelRule {
  genres?: string[];
  ratings?: string[];
  libraries?: string[];
  sourceIds?: string[];
  addedWithinDays?: number;
  maxRating?: string; // highest allowed rating on RATING_SCALE; items with unknown rating are excluded when set
  yearFrom?: number;
  yearTo?: number;
}

export interface Channel {
  id: string;
  number: number;
  name: string;
  mode: ChannelMode;
  sort_mode: SortMode;
  rule_json: string | null;
  epoch_ms: number;
  refresh_cron: string | null;
  bumper_source_id: string | null;
  bumper_every_n: number | null;
  pad_to_slot: number; // 0/1 — when true and a daypart boundary exists, pad with bumper/filler content to land exactly on it
  filler_style: FillerStyle;
  mid_break_minutes: number | null; // split programs longer than this into segments with a bumper break between them
  created_at: number;
}

export interface ChannelDaypart {
  id: string;
  channel_id: string;
  name: string;
  days_mask: number; // bit 0 = Sunday ... bit 6 = Saturday
  start_minute: number; // minutes since local midnight, inclusive
  end_minute: number; // minutes since local midnight, exclusive
  mode: ChannelMode;
  sort_mode: SortMode;
  rule_json: string | null;
  priority: number;
  created_at: number;
}

// A synthetic "returning soon" filler is generated on the fly (never stored as a media_item);
// this marks a ScheduledItem as one so the streaming engines know to render it instead of
// reading a file/URL.
export interface SyntheticFiller {
  kind: "returning_soon";
  nextTitle: string;
}

export interface ScheduledItem extends MediaItem {
  startMs: number; // absolute epoch ms when this item begins airing
  synthetic?: SyntheticFiller;
  // Where within stream_url's underlying media this scheduled airing starts, in ms. Nonzero
  // when a program has been split into segments for mid-show commercial breaks — each segment
  // shares the same stream_url but a different sourceOffsetMs, and duration_ms on a segment is
  // the segment's own length, not the full item's.
  sourceOffsetMs?: number;
}

export interface Profile {
  id: string;
  name: string;
  pin_hash: string | null;
  allowed_channel_ids: string | null; // JSON array or null
  created_at: number;
}

export interface Recording {
  id: string;
  channel_id: string;
  title: string;
  file_path: string;
  status: "recording" | "complete" | "failed";
  started_at: number;
  duration_ms: number;
  completed_at: number | null;
}
