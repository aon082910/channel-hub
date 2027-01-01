import { Router } from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import { db } from "../db.js";
import type { Channel } from "../types.js";
import { generateXmltv } from "../lib/xmltv.js";
import { generateM3u } from "../lib/m3u.js";
import { streamChannel } from "../lib/itemFeed.js";
import { buildHls, hlsSegmentPath } from "../lib/hls.js";
import { discoverPayload, deviceXml, baseUrl } from "../lib/hdhr.js";
import { listAuth, streamAuth, withStreamToken, STREAM_TOKEN } from "../lib/auth.js";

export const guideRouter = Router();

// Web players and Chromecast read these from another origin. The playlist and lineup carry the stream token, so
// with a token set they stay closed to other websites.
guideRouter.use(["/epg.xml", "/stream", "/hls"], cors());
if (!STREAM_TOKEN) guideRouter.use(["/playlist.m3u", "/lineup.json"], cors());

function publicBaseUrl(req: import("express").Request): string {
  return baseUrl(req);
}

function allChannels(): Channel[] {
  return db.prepare("SELECT * FROM channels ORDER BY number ASC").all() as unknown as Channel[];
}

guideRouter.get("/epg.xml", (_req, res) => {
  res.setHeader("Content-Type", "application/xml");
  res.send(generateXmltv(allChannels()));
});

guideRouter.get("/playlist.m3u", listAuth, (req, res) => {
  res.setHeader("Content-Type", "audio/x-mpegurl");
  res.send(generateM3u(allChannels(), publicBaseUrl(req)));
});

guideRouter.get("/stream/:id", streamAuth, (req, res) => {
  const channel = db.prepare("SELECT * FROM channels WHERE id = ?").get(req.params.id) as unknown as Channel | undefined;
  if (!channel) return res.status(404).end("channel not found");
  streamChannel(channel, res);
});

// --- HDHomeRun emulation, so Plex Live TV / other tuner-aware clients auto-discover channels ---

guideRouter.get("/discover.json", (req, res) => {
  res.json(discoverPayload(publicBaseUrl(req)));
});

guideRouter.get("/device.xml", (req, res) => {
  res.setHeader("Content-Type", "application/xml");
  res.send(deviceXml(publicBaseUrl(req)));
});

guideRouter.get("/lineup_status.json", (_req, res) => {
  res.json({ ScanInProgress: 0, ScanPossible: 1, Source: "Cable", SourceList: ["Cable"] });
});

guideRouter.post("/lineup.post", (_req, res) => {
  res.status(200).end();
});

guideRouter.get("/lineup.json", listAuth, (req, res) => {
  const base = publicBaseUrl(req);
  const lineup = allChannels().map((ch) => ({
    GuideNumber: String(ch.number),
    GuideName: ch.name,
    URL: withStreamToken(`${base}/stream/${ch.id}`),
  }));
  res.json(lineup);
});

// --- Adaptive HLS output, for clients that don't handle a single raw MPEG-TS stream well ---

guideRouter.get("/hls/:id/playlist.m3u8", streamAuth, async (req, res) => {
  const channel = db.prepare("SELECT * FROM channels WHERE id = ?").get(req.params.id) as unknown as Channel | undefined;
  if (!channel) return res.status(404).end("channel not found");
  try {
    const dir = await buildHls(channel);
    let playlist = fs.readFileSync(path.join(dir, "playlist.m3u8"), "utf8");
    // ffmpeg writes bare segment filenames; the browser fetches them relative to this URL, so
    // without embedding the token here every segment request would 401 against streamAuth.
    if (STREAM_TOKEN) {
      playlist = playlist.replace(/^(.+\.ts)$/gm, (line) => withStreamToken(line));
    }
    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    res.send(playlist);
  } catch (err) {
    res.status(503).end((err as Error).message);
  }
});

guideRouter.get("/hls/:id/:file", streamAuth, (req, res) => {
  const filePath = hlsSegmentPath(req.params.id, req.params.file);
  if (!filePath || !fs.existsSync(filePath)) return res.status(404).end();
  res.sendFile(filePath);
});
