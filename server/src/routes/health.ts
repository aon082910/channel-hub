import { Router } from "express";
import { db } from "../db.js";
import { uptimeSeconds, checkFfmpegAvailable, allViewerCounts } from "../lib/health.js";
import { activeHlsChannelIds } from "../lib/hls.js";
import type { Channel, MediaSource } from "../types.js";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  const sources = db.prepare("SELECT id, name, type, scan_cron, last_scanned_at FROM media_sources ORDER BY name ASC").all() as Pick<
    MediaSource,
    "id" | "name" | "type" | "scan_cron" | "last_scanned_at"
  >[];
  const channels = db.prepare("SELECT id, number, name FROM channels ORDER BY number ASC").all() as Pick<Channel, "id" | "number" | "name">[];

  const viewerCounts = allViewerCounts();
  const hlsActive = new Set(activeHlsChannelIds());

  res.json({
    uptimeSeconds: uptimeSeconds(),
    ffmpegAvailable: await checkFfmpegAvailable(),
    sources: sources.map((s) => ({ ...s, scanScheduled: !!s.scan_cron })),
    channels: channels.map((c) => ({
      ...c,
      activeViewers: viewerCounts[c.id] ?? 0,
      hlsPublisherActive: hlsActive.has(c.id),
    })),
  });
});
