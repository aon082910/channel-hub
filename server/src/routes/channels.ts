import { Router } from "express";
import { v4 as uuid } from "uuid";
import { db, withTransaction } from "../db.js";
import type { Channel } from "../types.js";
import { currentPlaybackPosition, upcomingItems } from "../lib/scheduler.js";
import { parseChannelDescription } from "../lib/nlChannel.js";

export const channelsRouter = Router();

channelsRouter.get("/", (_req, res) => {
  const channels = db.prepare("SELECT * FROM channels ORDER BY number ASC").all();
  res.json(channels);
});

channelsRouter.post("/suggest-rule", (req, res) => {
  const description = String(req.body?.description ?? "");
  if (!description.trim()) return res.status(400).json({ error: "description is required" });
  res.json(parseChannelDescription(description));
});

channelsRouter.post("/", (req, res) => {
  const { number, name, mode, sort_mode, rule, item_ids, bumper_source_id, bumper_every_n, pad_to_slot, filler_style, mid_break_minutes } = req.body ?? {};
  if (!number || !name) return res.status(400).json({ error: "number and name are required" });

  const channel: Channel = {
    id: uuid(),
    number,
    name,
    mode: mode ?? "manual",
    sort_mode: sort_mode ?? "sequential",
    rule_json: rule ? JSON.stringify(rule) : null,
    epoch_ms: Date.now(),
    refresh_cron: null,
    bumper_source_id: bumper_source_id ?? null,
    bumper_every_n: bumper_every_n ?? null,
    pad_to_slot: pad_to_slot ? 1 : 0,
    filler_style: filler_style ?? "bumpers",
    mid_break_minutes: mid_break_minutes ?? null,
    created_at: Date.now(),
  };

  withTransaction(() => {
    db.prepare(
      `INSERT INTO channels (id, number, name, mode, sort_mode, rule_json, epoch_ms, refresh_cron, bumper_source_id, bumper_every_n, pad_to_slot, filler_style, mid_break_minutes, created_at)
       VALUES (@id, @number, @name, @mode, @sort_mode, @rule_json, @epoch_ms, @refresh_cron, @bumper_source_id, @bumper_every_n, @pad_to_slot, @filler_style, @mid_break_minutes, @created_at)`
    ).run(channel as unknown as Record<string, string | number | null>);

    if (channel.mode === "manual" && Array.isArray(item_ids)) {
      const insertItem = db.prepare(
        "INSERT INTO channel_items (id, channel_id, media_item_id, position) VALUES (?, ?, ?, ?)"
      );
      item_ids.forEach((mediaItemId: string, position: number) => {
        insertItem.run(uuid(), channel.id, mediaItemId, position);
      });
    }
  });

  res.status(201).json(channel);
});

channelsRouter.patch("/:id", (req, res) => {
  const existing = db.prepare("SELECT * FROM channels WHERE id = ?").get(req.params.id) as unknown as Channel | undefined;
  if (!existing) return res.status(404).json({ error: "channel not found" });

  const { name, sort_mode, rule, bumper_source_id, bumper_every_n, pad_to_slot, filler_style, mid_break_minutes } = req.body ?? {};
  const updated: Channel = {
    ...existing,
    name: name ?? existing.name,
    sort_mode: sort_mode ?? existing.sort_mode,
    rule_json: rule !== undefined ? (rule ? JSON.stringify(rule) : null) : existing.rule_json,
    bumper_source_id: bumper_source_id !== undefined ? bumper_source_id : existing.bumper_source_id,
    bumper_every_n: bumper_every_n !== undefined ? bumper_every_n : existing.bumper_every_n,
    pad_to_slot: pad_to_slot !== undefined ? (pad_to_slot ? 1 : 0) : existing.pad_to_slot,
    filler_style: filler_style ?? existing.filler_style,
    mid_break_minutes: mid_break_minutes !== undefined ? mid_break_minutes : existing.mid_break_minutes,
  };

  db.prepare(
    `UPDATE channels SET name=@name, sort_mode=@sort_mode, rule_json=@rule_json,
       bumper_source_id=@bumper_source_id, bumper_every_n=@bumper_every_n, pad_to_slot=@pad_to_slot,
       filler_style=@filler_style, mid_break_minutes=@mid_break_minutes WHERE id=@id`
  ).run({
    id: updated.id,
    name: updated.name,
    sort_mode: updated.sort_mode,
    rule_json: updated.rule_json,
    bumper_source_id: updated.bumper_source_id,
    bumper_every_n: updated.bumper_every_n,
    pad_to_slot: updated.pad_to_slot,
    filler_style: updated.filler_style,
    mid_break_minutes: updated.mid_break_minutes,
  });

  res.json(updated);
});

channelsRouter.put("/:id/items", (req, res) => {
  const { item_ids } = req.body ?? {};
  if (!Array.isArray(item_ids)) return res.status(400).json({ error: "item_ids must be an array" });

  withTransaction(() => {
    db.prepare("DELETE FROM channel_items WHERE channel_id = ?").run(req.params.id);
    const insertItem = db.prepare(
      "INSERT INTO channel_items (id, channel_id, media_item_id, position) VALUES (?, ?, ?, ?)"
    );
    item_ids.forEach((mediaItemId: string, position: number) => {
      insertItem.run(uuid(), req.params.id, mediaItemId, position);
    });
  });
  res.status(204).end();
});

channelsRouter.delete("/:id", (req, res) => {
  db.prepare("DELETE FROM channels WHERE id = ?").run(req.params.id);
  res.status(204).end();
});

channelsRouter.get("/:id/now", (req, res) => {
  const channel = db.prepare("SELECT * FROM channels WHERE id = ?").get(req.params.id) as unknown as Channel | undefined;
  if (!channel) return res.status(404).json({ error: "channel not found" });
  const position = currentPlaybackPosition(channel);
  const upcoming = upcomingItems(channel, 6 * 3600000).slice(0, 20);
  res.json({ now: position, upcoming });
});
