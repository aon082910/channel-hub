import { Router } from "express";
import fs from "node:fs";
import { db } from "../db.js";
import { startRecording, deleteRecording } from "../lib/recording.js";
import type { Channel, Recording } from "../types.js";

export const recordingsRouter = Router();

recordingsRouter.get("/", (_req, res) => {
  const recordings = db.prepare("SELECT * FROM recordings ORDER BY started_at DESC").all();
  res.json(recordings);
});

recordingsRouter.post("/channels/:channelId", (req, res) => {
  const channel = db.prepare("SELECT * FROM channels WHERE id = ?").get(req.params.channelId) as unknown as Channel | undefined;
  if (!channel) return res.status(404).json({ error: "channel not found" });
  const minutes = Number(req.body?.durationMinutes ?? 30);
  if (!minutes || minutes <= 0 || minutes > 360) {
    return res.status(400).json({ error: "durationMinutes must be between 1 and 360" });
  }
  const recording = startRecording(channel, minutes);
  res.status(201).json(recording);
});

recordingsRouter.get("/:id/file", (req, res) => {
  const recording = db.prepare("SELECT * FROM recordings WHERE id = ?").get(req.params.id) as unknown as Recording | undefined;
  if (!recording || !fs.existsSync(recording.file_path)) return res.status(404).end();
  res.download(recording.file_path, `${recording.title}.ts`);
});

recordingsRouter.delete("/:id", (req, res) => {
  deleteRecording(req.params.id);
  res.status(204).end();
});
