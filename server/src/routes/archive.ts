import { Router } from "express";
import { v4 as uuid } from "uuid";
import { db, withTransaction } from "../db.js";
import { searchArchiveCommercials, resolveArchiveItemFile } from "../lib/archiveOrg.js";
import { probeDurationMs } from "../lib/probe.js";
import type { MediaSource } from "../types.js";

export const archiveRouter = Router();

const ARCHIVE_SOURCE_NAME = "Archive.org Commercials (public domain)";

function getOrCreateArchiveSource(): MediaSource {
  const existing = db.prepare("SELECT * FROM media_sources WHERE type = 'archive'").get() as unknown as MediaSource | undefined;
  if (existing) return existing;

  const source: MediaSource = {
    id: uuid(),
    name: ARCHIVE_SOURCE_NAME,
    type: "archive",
    base_url: null,
    token: null,
    root_path: null,
    scan_cron: null,
    last_scanned_at: null,
    created_at: Date.now(),
  };
  db.prepare(
    `INSERT INTO media_sources (id, name, type, base_url, token, root_path, scan_cron, last_scanned_at, created_at)
     VALUES (@id, @name, @type, @base_url, @token, @root_path, @scan_cron, @last_scanned_at, @created_at)`
  ).run(source as unknown as Record<string, string | number | null>);
  return source;
}

archiveRouter.get("/search", async (req, res) => {
  const q = String(req.query.q ?? "");
  try {
    const results = await searchArchiveCommercials(q);
    res.json(results);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

archiveRouter.post("/import", async (req, res) => {
  const items = req.body?.items as { identifier: string; title: string }[] | undefined;
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "items array is required" });

  const source = getOrCreateArchiveSource();
  const imported: string[] = [];
  const failed: { identifier: string; error: string }[] = [];

  for (const { identifier, title } of items) {
    try {
      const file = await resolveArchiveItemFile(identifier, title);
      if (!file) {
        failed.push({ identifier, error: "no playable file found in this item" });
        continue;
      }
      const durationMs = await probeDurationMs(file.downloadUrl);
      if (!durationMs) {
        failed.push({ identifier, error: "could not determine duration" });
        continue;
      }
      withTransaction(() => {
        db.prepare(
          `INSERT INTO media_items (id, source_id, external_id, title, summary, genres, rating, year, library_name, duration_ms, stream_url, added_at, item_type)
           VALUES (@id, @source_id, @external_id, @title, NULL, NULL, NULL, NULL, 'Archive.org', @duration_ms, @stream_url, @added_at, 'bumper')
           ON CONFLICT(source_id, external_id) DO UPDATE SET title=excluded.title, duration_ms=excluded.duration_ms, stream_url=excluded.stream_url`
        ).run({
          id: uuid(),
          source_id: source.id,
          external_id: identifier,
          title: title || identifier,
          duration_ms: durationMs,
          stream_url: file.downloadUrl,
          added_at: Date.now(),
        });
      });
      imported.push(identifier);
    } catch (err) {
      failed.push({ identifier, error: (err as Error).message });
    }
  }

  res.json({ sourceId: source.id, imported, failed });
});
