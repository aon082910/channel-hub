import { Router } from "express";
import { v4 as uuid } from "uuid";
import { db } from "../db.js";
import { scanSource } from "../lib/scan.js";
import { encryptSecret } from "../lib/crypto.js";
import { scheduleSource, unscheduleSource } from "../lib/scanScheduler.js";
import type { MediaSource } from "../types.js";

export const mediaSourcesRouter = Router();

function redact(source: Record<string, unknown>) {
  const { token, ...rest } = source;
  return { ...rest, hasToken: !!token };
}

mediaSourcesRouter.get("/", (_req, res) => {
  const sources = db.prepare("SELECT * FROM media_sources ORDER BY created_at ASC").all() as Record<string, unknown>[];
  res.json(sources.map(redact));
});

mediaSourcesRouter.post("/", (req, res) => {
  const { name, type, base_url, token, root_path, scan_cron } = req.body ?? {};
  if (!name || !type) return res.status(400).json({ error: "name and type are required" });

  const source: MediaSource = {
    id: uuid(),
    name,
    type,
    base_url: base_url ?? null,
    token: token ? encryptSecret(token) : null,
    root_path: root_path ?? null,
    scan_cron: scan_cron || null,
    last_scanned_at: null,
    created_at: Date.now(),
  };
  db.prepare(
    `INSERT INTO media_sources (id, name, type, base_url, token, root_path, scan_cron, last_scanned_at, created_at)
     VALUES (@id, @name, @type, @base_url, @token, @root_path, @scan_cron, @last_scanned_at, @created_at)`
  ).run(source as unknown as Record<string, string | number | null>);
  scheduleSource(source);
  res.status(201).json(redact(source as unknown as Record<string, unknown>));
});

mediaSourcesRouter.patch("/:id", (req, res) => {
  const existing = db.prepare("SELECT * FROM media_sources WHERE id = ?").get(req.params.id) as unknown as MediaSource | undefined;
  if (!existing) return res.status(404).json({ error: "source not found" });

  const { name, base_url, token, root_path, scan_cron } = req.body ?? {};
  const updated: MediaSource = {
    ...existing,
    name: name ?? existing.name,
    base_url: base_url !== undefined ? base_url : existing.base_url,
    token: token ? encryptSecret(token) : existing.token,
    root_path: root_path !== undefined ? root_path : existing.root_path,
    scan_cron: scan_cron !== undefined ? scan_cron || null : existing.scan_cron,
  };

  db.prepare(
    `UPDATE media_sources SET name=@name, base_url=@base_url, token=@token, root_path=@root_path, scan_cron=@scan_cron WHERE id=@id`
  ).run({
    id: updated.id,
    name: updated.name,
    base_url: updated.base_url,
    token: updated.token,
    root_path: updated.root_path,
    scan_cron: updated.scan_cron,
  });
  scheduleSource(updated);
  res.json(redact(updated as unknown as Record<string, unknown>));
});

mediaSourcesRouter.delete("/:id", (req, res) => {
  db.prepare("DELETE FROM media_sources WHERE id = ?").run(req.params.id);
  unscheduleSource(req.params.id);
  res.status(204).end();
});

mediaSourcesRouter.post("/:id/scan", async (req, res) => {
  const source = db.prepare("SELECT * FROM media_sources WHERE id = ?").get(req.params.id) as unknown as MediaSource | undefined;
  if (!source) return res.status(404).json({ error: "source not found" });
  try {
    const count = await scanSource(source);
    db.prepare("UPDATE media_sources SET last_scanned_at = ? WHERE id = ?").run(Date.now(), source.id);
    res.json({ scanned: count });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

mediaSourcesRouter.get("/:id/items", (req, res) => {
  const items = db.prepare("SELECT * FROM media_items WHERE source_id = ? ORDER BY title ASC").all(req.params.id);
  res.json(items);
});

mediaSourcesRouter.patch("/:id/items/:itemId", (req, res) => {
  const { item_type } = req.body ?? {};
  if (item_type !== "program" && item_type !== "bumper") {
    return res.status(400).json({ error: "item_type must be 'program' or 'bumper'" });
  }
  db.prepare("UPDATE media_items SET item_type = ? WHERE id = ? AND source_id = ?").run(item_type, req.params.itemId, req.params.id);
  res.status(204).end();
});
