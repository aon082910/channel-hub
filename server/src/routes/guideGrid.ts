import { Router } from "express";
import { db } from "../db.js";
import type { Channel } from "../types.js";
import { upcomingItems } from "../lib/scheduler.js";

export const guideGridRouter = Router();

guideGridRouter.get("/", (req, res) => {
  const hours = Number(req.query.hours ?? 6);
  const windowMs = Math.min(Math.max(hours, 1), 48) * 3600000;
  const channels = db.prepare("SELECT * FROM channels ORDER BY number ASC").all() as unknown as Channel[];

  const now = Date.now();
  const grid = channels.map((channel) => ({
    channel,
    items: upcomingItems(channel, windowMs, now).map((item) => ({
      id: item.id,
      title: item.title,
      summary: item.summary,
      genres: item.genres,
      itemType: item.item_type,
      startMs: item.startMs,
      endMs: item.startMs + item.duration_ms,
    })),
  }));

  res.json({ now, windowMs, grid });
});
