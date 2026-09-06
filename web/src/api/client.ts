export interface MediaSource {
  id: string;
  name: string;
  type: "plex" | "jellyfin" | "emby" | "local" | "archive";
  base_url: string | null;
  hasToken: boolean;
  root_path: string | null;
  scan_cron: string | null;
  last_scanned_at: number | null;
  created_at: number;
}

export type ItemType = "program" | "bumper";
export type SortMode = "sequential" | "shuffle" | "round_robin" | "series_order";
export type FillerStyle = "bumpers" | "returning_soon" | "both";

export interface MediaItem {
  id: string;
  source_id: string;
  title: string;
  summary: string | null;
  genres: string | null;
  rating: string | null;
  year: number | null;
  library_name: string | null;
  duration_ms: number;
  item_type: ItemType;
  series_title: string | null;
  season_number: number | null;
  episode_number: number | null;
  source_name?: string;
}

export const RATING_SCALE = ["G", "TV-Y", "TV-Y7", "TV-G", "PG", "TV-PG", "PG-13", "TV-14", "R", "NC-17", "TV-MA"];

export interface ChannelRule {
  genres?: string[];
  ratings?: string[];
  libraries?: string[];
  sourceIds?: string[];
  addedWithinDays?: number;
  maxRating?: string;
  yearFrom?: number;
  yearTo?: number;
}

export interface Channel {
  id: string;
  number: number;
  name: string;
  mode: "manual" | "rule";
  sort_mode: SortMode;
  rule_json: string | null;
  epoch_ms: number;
  bumper_source_id: string | null;
  bumper_every_n: number | null;
  pad_to_slot: number;
  filler_style: FillerStyle;
  mid_break_minutes: number | null;
  created_at: number;
}

export interface ChannelDaypart {
  id: string;
  channel_id: string;
  name: string;
  days_mask: number;
  start_minute: number;
  end_minute: number;
  mode: "manual" | "rule";
  sort_mode: SortMode;
  rule_json: string | null;
  priority: number;
  created_at: number;
}

export interface GridItem {
  id: string;
  title: string;
  summary: string | null;
  genres: string | null;
  itemType: ItemType;
  startMs: number;
  endMs: number;
}

export interface GuideGrid {
  now: number;
  windowMs: number;
  grid: { channel: Channel; items: GridItem[] }[];
}

export interface HealthReport {
  uptimeSeconds: number;
  ffmpegAvailable: boolean;
  sources: { id: string; name: string; type: string; scan_cron: string | null; last_scanned_at: number | null; scanScheduled: boolean }[];
  channels: { id: string; number: number; name: string; activeViewers: number; hlsPublisherActive: boolean }[];
}

export interface Recording {
  id: string;
  channel_id: string;
  title: string;
  status: "recording" | "complete" | "failed";
  started_at: number;
  duration_ms: number;
  completed_at: number | null;
}

export interface Profile {
  id: string;
  name: string;
  hasPin: boolean;
  allowed_channel_ids: string | null;
  created_at: number;
}

export interface ArchiveSearchResult {
  identifier: string;
  title: string;
  description: string | null;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) throw new Error(await res.text());
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  listSources: () => request<MediaSource[]>("/api/media-sources"),
  createSource: (body: Record<string, unknown>) =>
    request<MediaSource>("/api/media-sources", { method: "POST", body: JSON.stringify(body) }),
  updateSource: (id: string, body: Record<string, unknown>) =>
    request<MediaSource>(`/api/media-sources/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSource: (id: string) => request<void>(`/api/media-sources/${id}`, { method: "DELETE" }),
  scanSource: (id: string) => request<{ scanned: number }>(`/api/media-sources/${id}/scan`, { method: "POST" }),
  listSourceItems: (id: string) => request<MediaItem[]>(`/api/media-sources/${id}/items`),
  setItemType: (sourceId: string, itemId: string, item_type: ItemType) =>
    request<void>(`/api/media-sources/${sourceId}/items/${itemId}`, { method: "PATCH", body: JSON.stringify({ item_type }) }),

  searchCatalog: (params: { q?: string; sourceId?: string; itemType?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.sourceId) qs.set("sourceId", params.sourceId);
    if (params.itemType) qs.set("itemType", params.itemType);
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.offset) qs.set("offset", String(params.offset));
    return request<{ items: MediaItem[]; total: number }>(`/api/catalog?${qs.toString()}`);
  },

  listChannels: () => request<Channel[]>("/api/channels"),
  createChannel: (body: Record<string, unknown>) =>
    request<Channel>("/api/channels", { method: "POST", body: JSON.stringify(body) }),
  updateChannel: (id: string, body: Record<string, unknown>) =>
    request<Channel>(`/api/channels/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  setChannelItems: (id: string, item_ids: string[]) =>
    request<void>(`/api/channels/${id}/items`, { method: "PUT", body: JSON.stringify({ item_ids }) }),
  deleteChannel: (id: string) => request<void>(`/api/channels/${id}`, { method: "DELETE" }),
  channelNow: (id: string) => request<{ now: unknown; upcoming: unknown[] }>(`/api/channels/${id}/now`),
  suggestRule: (description: string) =>
    request<{ rule: ChannelRule; suggestedName: string }>("/api/channels/suggest-rule", {
      method: "POST",
      body: JSON.stringify({ description }),
    }),

  listDayparts: (channelId: string) => request<ChannelDaypart[]>(`/api/channels/${channelId}/dayparts`),
  createDaypart: (channelId: string, body: Record<string, unknown>) =>
    request<ChannelDaypart>(`/api/channels/${channelId}/dayparts`, { method: "POST", body: JSON.stringify(body) }),
  deleteDaypart: (channelId: string, daypartId: string) =>
    request<void>(`/api/channels/${channelId}/dayparts/${daypartId}`, { method: "DELETE" }),

  guideGrid: (hours: number) => request<GuideGrid>(`/api/guide/grid?hours=${hours}`),

  exportConfig: () => request<unknown>("/api/config/export?includeSecrets=true"),
  importConfig: (payload: unknown) =>
    request<{ imported: boolean }>("/api/config/import", { method: "POST", body: JSON.stringify(payload) }),
  streamToken: () => request<{ token: string | null }>("/api/config/stream-token"),

  health: () => request<HealthReport>("/api/health"),

  listRecordings: () => request<Recording[]>("/api/recordings"),
  startRecording: (channelId: string, durationMinutes: number) =>
    request<Recording>(`/api/recordings/channels/${channelId}`, { method: "POST", body: JSON.stringify({ durationMinutes }) }),
  deleteRecording: (id: string) => request<void>(`/api/recordings/${id}`, { method: "DELETE" }),
  recordingFileUrl: (id: string) => `/api/recordings/${id}/file`,

  listProfiles: () => request<Profile[]>("/api/profiles"),
  createProfile: (body: Record<string, unknown>) =>
    request<Profile>("/api/profiles", { method: "POST", body: JSON.stringify(body) }),
  deleteProfile: (id: string) => request<void>(`/api/profiles/${id}`, { method: "DELETE" }),
  verifyPin: (id: string, pin: string) =>
    request<{ ok: boolean }>(`/api/profiles/${id}/verify-pin`, { method: "POST", body: JSON.stringify({ pin }) }),

  searchArchiveCommercials: (q: string) => request<ArchiveSearchResult[]>(`/api/archive/search?q=${encodeURIComponent(q)}`),
  importArchiveCommercials: (items: { identifier: string; title: string }[]) =>
    request<{ sourceId: string; imported: string[]; failed: { identifier: string; error: string }[] }>("/api/archive/import", {
      method: "POST",
      body: JSON.stringify({ items }),
    }),
};
