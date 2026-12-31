import { v4 as uuid } from "uuid";
import { db, withTransaction } from "../db.js";
import { scanPlex } from "./plex.js";
import { scanJellyfin } from "./jellyfin.js";
import { scanLocalFolder } from "./localFolder.js";
import { decryptSecret } from "./crypto.js";
import type { MediaSource } from "../types.js";

interface ScanResultRow {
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

export async function scanSource(source: MediaSource): Promise<number> {
  const decrypted: MediaSource = { ...source, token: decryptSecret(source.token) };
  let items: ScanResultRow[];

  switch (decrypted.type) {
    case "plex":
      items = await scanPlex(decrypted);
      break;
    case "jellyfin":
      items = await scanJellyfin(decrypted, "jellyfin");
      break;
    case "emby":
      items = await scanJellyfin(decrypted, "emby");
      break;
    case "local":
      items = await scanLocalFolder(decrypted);
      break;
    default:
      throw new Error(`Unknown source type: ${decrypted.type}`);
  }

  const upsert = db.prepare(`
    INSERT INTO media_items (id, source_id, external_id, title, summary, genres, rating, year, library_name, duration_ms, stream_url, added_at, series_title, season_number, episode_number)
    VALUES (@id, @source_id, @external_id, @title, @summary, @genres, @rating, @year, @library_name, @duration_ms, @stream_url, @added_at, @series_title, @season_number, @episode_number)
    ON CONFLICT(source_id, external_id) DO UPDATE SET
      title=excluded.title, summary=excluded.summary, genres=excluded.genres, rating=excluded.rating,
      year=excluded.year, library_name=excluded.library_name, duration_ms=excluded.duration_ms, stream_url=excluded.stream_url,
      series_title=excluded.series_title, season_number=excluded.season_number, episode_number=excluded.episode_number
  `);

  const now = Date.now();
  withTransaction(() => {
    for (const row of items) {
      if (!row.durationMs) continue;
      upsert.run({
        id: uuid(),
        source_id: source.id,
        external_id: row.externalId,
        title: row.title,
        summary: row.summary,
        genres: row.genres.join(","),
        rating: row.rating,
        year: row.year,
        library_name: row.libraryName,
        duration_ms: row.durationMs,
        stream_url: row.streamUrl,
        added_at: now,
        series_title: row.seriesTitle,
        season_number: row.seasonNumber,
        episode_number: row.episodeNumber,
      });
    }
    // What is no longer in the library must leave the schedule. Nothing found at all is more likely a drive that
    // is not mounted, and removing an item also takes it out of the channels it was put in by hand.
    if (!items.length) return;
    const seen = new Set(items.map((row) => row.externalId));
    const saved = db.prepare("SELECT id, external_id FROM media_items WHERE source_id = ?").all(source.id) as { id: string; external_id: string }[];
    const remove = db.prepare("DELETE FROM media_items WHERE id = ?");
    for (const item of saved) if (!seen.has(item.external_id)) remove.run(item.id);
  });
  return items.filter((row) => row.durationMs).length;
}
