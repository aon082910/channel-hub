import fetch from "node-fetch";
import type { MediaSource } from "../types.js";

interface PlexScanResult {
  externalId: string;
  title: string;
  summary: string | null;
  genres: string[];
  rating: string | null;
  year: number | null;
  libraryName: string;
  durationMs: number;
  streamUrl: string;
  seriesTitle: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
}

interface PlexMediaContainer<T> {
  MediaContainer: { Metadata?: T[]; Directory?: T[] };
}

export async function scanPlex(source: MediaSource): Promise<PlexScanResult[]> {
  if (!source.base_url || !source.token) throw new Error("Plex source missing base_url or token");
  const base = source.base_url.replace(/\/$/, "");
  const headers = { "X-Plex-Token": source.token, Accept: "application/json" };

  // An error answer must stop the scan: a section that looks empty would have its items removed.
  const get = async <T>(url: string): Promise<PlexMediaContainer<T>> => {
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`Plex answered ${res.status}`);
    const body = (await res.json()) as PlexMediaContainer<T>;
    if (!body?.MediaContainer) throw new Error("Plex sent an answer without a list");
    return body;
  };

  const sections = await get<{ key: string; title: string; type: string }>(`${base}/library/sections`);
  const dirs = sections.MediaContainer.Directory ?? [];

  const results: PlexScanResult[] = [];
  for (const dir of dirs) {
    if (dir.type !== "movie" && dir.type !== "show") continue;
    const items = await get<any>(`${base}/library/sections/${dir.key}/all?type=${dir.type === "movie" ? 1 : 4}`);
    for (const m of items.MediaContainer.Metadata ?? []) {
      const part = m.Media?.[0]?.Part?.[0];
      if (!part) continue;
      results.push({
        externalId: String(m.ratingKey),
        title: m.title ?? "Untitled",
        summary: m.summary ?? null,
        genres: (m.Genre ?? []).map((g: any) => g.tag),
        rating: m.contentRating ?? null,
        year: m.year ?? null,
        libraryName: dir.title,
        durationMs: m.duration ?? part.duration ?? 0,
        streamUrl: `${base}${part.key}`, // the token is added at play time (see streamUrl.ts), never stored
        seriesTitle: dir.type === "show" ? m.grandparentTitle ?? null : null,
        seasonNumber: dir.type === "show" ? m.parentIndex ?? null : null,
        episodeNumber: dir.type === "show" ? m.index ?? null : null,
      });
    }
  }
  return results;
}
