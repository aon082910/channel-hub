import fetch from "node-fetch";
import type { MediaSource } from "../types.js";

interface JellyfinScanResult {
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

const FIELDS = "Genres,OfficialRating,ProductionYear,Overview,RunTimeTicks,ParentId,SeriesName,ParentIndexNumber,IndexNumber";

// Emby's API shape is compatible with Jellyfin for the endpoints used here.
export async function scanJellyfin(source: MediaSource, flavor: "jellyfin" | "emby" = "jellyfin"): Promise<JellyfinScanResult[]> {
  if (!source.base_url || !source.token) throw new Error(`${flavor} source missing base_url or token`);
  const base = source.base_url.replace(/\/$/, "");
  const authHeader = { "X-Emby-Token": source.token };

  const viewsRes = await fetch(`${base}/Items?Recursive=true&IncludeItemTypes=Movie,Episode&Fields=${FIELDS}`, {
    headers: authHeader,
  });
  if (!viewsRes.ok) throw new Error(`${flavor} answered ${viewsRes.status}`);
  const data = (await viewsRes.json()) as { Items: any[] };

  const results: JellyfinScanResult[] = [];
  for (const item of data.Items ?? []) {
    const isEpisode = item.Type === "Episode" || !!item.SeriesName;
    results.push({
      externalId: item.Id,
      title: item.Name ?? "Untitled",
      summary: item.Overview ?? null,
      genres: item.Genres ?? [],
      rating: item.OfficialRating ?? null,
      year: item.ProductionYear ?? null,
      libraryName: item.SeriesName ?? "Library",
      durationMs: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 10000) : 0,
      streamUrl: `${base}/Videos/${item.Id}/stream?static=true`, // the token is added at play time (see streamUrl.ts), never stored
      seriesTitle: isEpisode ? item.SeriesName ?? null : null,
      seasonNumber: isEpisode ? item.ParentIndexNumber ?? null : null,
      episodeNumber: isEpisode ? item.IndexNumber ?? null : null,
    });
  }
  return results;
}
