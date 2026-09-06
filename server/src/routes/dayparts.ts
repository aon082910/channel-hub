import { Router } from "express";
import { v4 as uuid } from "uuid";
import { db, withTransaction } from "../db.js";
import type { ChannelDaypart } from "../types.js";

export const daypartsRouter = Router({ mergeParams: true });

interface ChannelParams {
  channelId: string;
}

interface DaypartParams extends ChannelParams {
  daypartId: string;
}

daypartsRouter.get<ChannelParams>("/", (req, res) => {
  const dayparts = db
    .prepare("SELECT * FROM channel_dayparts WHERE channel_id = ? ORDER BY priority DESC, start_minute ASC")
    .all(req.params.channelId);
  res.json(dayparts);
});

daypartsRouter.post<ChannelParams>("/", (req, res) => {
  const { name, days_mask, start_minute, end_minute, mode, sort_mode, rule, priority, item_ids } = req.body ?? {};
  if (!name || days_mask === undefined || start_minute === undefined || end_minute === undefined) {
    return res.status(400).json({ error: "name, days_mask, start_minute, end_minute are required" });
  }
  if (start_minute < 0 || end_minute > 1440 || start_minute >= end_minute) {
    return res.status(400).json({ error: "start_minute/end_minute must satisfy 0 <= start < end <= 1440" });
  }

  const daypart: ChannelDaypart = {
    id: uuid(),
    channel_id: req.params.channelId,
    name,
    days_mask,
    start_minute,
    end_minute,
    mode: mode ?? "manual",
    sort_mode: sort_mode ?? "sequential",
    rule_json: rule ? JSON.stringify(rule) : null,
    priority: priority ?? 0,
    created_at: Date.now(),
  };

  withTransaction(() => {
    db.prepare(
      `INSERT INTO channel_dayparts (id, channel_id, name, days_mask, start_minute, end_minute, mode, sort_mode, rule_json, priority, created_at)
       VALUES (@id, @channel_id, @name, @days_mask, @start_minute, @end_minute, @mode, @sort_mode, @rule_json, @priority, @created_at)`
    ).run(daypart as unknown as Record<string, string | number | null>);

    if (daypart.mode === "manual" && Array.isArray(item_ids)) {
      const insertItem = db.prepare(
        "INSERT INTO daypart_items (id, daypart_id, media_item_id, position) VALUES (?, ?, ?, ?)"
      );
      item_ids.forEach((mediaItemId: string, position: number) => {
        insertItem.run(uuid(), daypart.id, mediaItemId, position);
      });
    }
  });

  res.status(201).json(daypart);
});

daypartsRouter.delete<DaypartParams>("/:daypartId", (req, res) => {
  db.prepare("DELETE FROM channel_dayparts WHERE id = ? AND channel_id = ?").run(req.params.daypartId, req.params.channelId);
  res.status(204).end();
});
