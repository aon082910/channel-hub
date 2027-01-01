import { spawn, ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { v4 as uuid } from "uuid";
import { db } from "../db.js";
import { STREAM_TOKEN } from "./auth.js";
import type { Channel, Recording } from "../types.js";

const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
const RECORDINGS_DIR = path.join(dataDir, "recordings");
fs.mkdirSync(RECORDINGS_DIR, { recursive: true });

const activeProcs = new Map<string, ChildProcess>();
const endedByUs = new Set<string>();

/** For the start of the server, when nothing can be recording: a crash or power cut left these rows behind. */
export function failUnfinishedRecordings(): void {
  db.prepare("UPDATE recordings SET status = 'failed', completed_at = ? WHERE status = 'recording'").run(Date.now());
}

export function startRecording(channel: Channel, durationMinutes: number): Recording {
  const id = uuid();
  const fileName = `${channel.name.replace(/[^\w.-]+/g, "_")}_${Date.now()}.ts`;
  const filePath = path.join(RECORDINGS_DIR, fileName);
  const durationMs = durationMinutes * 60000;
  const port = process.env.PORT ?? 8085;
  const tokenQs = STREAM_TOKEN ? `?token=${encodeURIComponent(STREAM_TOKEN)}` : "";
  const sourceUrl = `http://127.0.0.1:${port}/stream/${channel.id}${tokenQs}`;

  const recording: Recording = {
    id,
    channel_id: channel.id,
    title: channel.name,
    file_path: filePath,
    status: "recording",
    started_at: Date.now(),
    duration_ms: durationMs,
    completed_at: null,
  };
  db.prepare(
    `INSERT INTO recordings (id, channel_id, title, file_path, status, started_at, duration_ms, completed_at)
     VALUES (@id, @channel_id, @title, @file_path, @status, @started_at, @duration_ms, @completed_at)`
  ).run(recording as unknown as Record<string, string | number | null>);

  // Deliberately no ffmpeg "-t": each item in the underlying channel stream restarts its own
  // PTS, and ffmpeg's discontinuity compensation can make its corrected timeline jump ahead by
  // several seconds at every item boundary — so "-t" (which limits by that timeline) can cut
  // the recording short after just a few real seconds. A wall-clock timer is reliable instead.
  const proc = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-i", sourceUrl,
    "-c", "copy",
    filePath,
  ]);
  activeProcs.set(id, proc);

  const timer = setTimeout(() => stopRecording(id), durationMs);

  // ffmpeg missing or not startable: without a listener this event ends the server. "close" follows it and marks the recording failed.
  proc.on("error", (err) => console.error(`[recording] ffmpeg: ${err.message}`));
  proc.on("close", (code) => {
    clearTimeout(timer);
    activeProcs.delete(id);
    db.prepare("UPDATE recordings SET status = ?, completed_at = ? WHERE id = ?").run(
      code === 0 || (endedByUs.delete(id) && (code === null || code === 255)) ? "complete" : "failed", // ffmpeg ends with 255 after SIGINT
      Date.now(),
      id
    );
  });

  return recording;
}

export function stopRecording(id: string): void {
  if (activeProcs.get(id)?.kill("SIGINT")) endedByUs.add(id); // SIGINT lets ffmpeg finalize the container instead of leaving a corrupt file
  activeProcs.delete(id);
}

/** Ends every running recording and waits until ffmpeg has finished the files and their end is saved. */
export async function stopAllRecordings(timeoutMs: number): Promise<void> {
  const procs = [...activeProcs.values()];
  const closed = procs.map((proc) => new Promise<void>((resolve) => proc.once("close", () => resolve())));
  for (const id of [...activeProcs.keys()]) stopRecording(id);
  await Promise.race([Promise.all(closed), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
  for (const proc of procs) if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
}

export function deleteRecording(id: string): void {
  const recording = db.prepare("SELECT * FROM recordings WHERE id = ?").get(id) as unknown as Recording | undefined;
  if (!recording) return;
  stopRecording(id);
  fs.rm(recording.file_path, { force: true }, () => {});
  db.prepare("DELETE FROM recordings WHERE id = ?").run(id);
}
