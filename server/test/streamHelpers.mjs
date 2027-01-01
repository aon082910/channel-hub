// Helpers for the streaming tests: the server's own modules in this process, on a temp data folder,
// with either the real ffmpeg or a small node script in its place.
import { createRequire, syncBuiltinESMExports } from "node:module";
import { spawnSync } from "node:child_process";
import { Writable } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "tsx/esm/api";

export const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "channelhub-stream-"));
process.env.DATA_DIR = dataDir;
process.env.STREAM_TOKEN = "";
register();
export const load = (file) => import(`../src/${file}`);
export const { db } = await load("db.ts");
process.on("exit", () => { // the clips are too big to leave behind
  try { db.close(); } catch { /* already closed */ }
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* still in use */ }
});
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

export async function until(check, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (check()) return true;
  return false;
}

const childProcess = createRequire(import.meta.url)("node:child_process");
const realSpawn = childProcess.spawn;

/** Every "ffmpeg" started from now on runs the script that pick(args) returns. Returns the list of starts. */
export function fakeFfmpeg(pick) {
  const starts = [];
  childProcess.spawn = (command, args, options) => {
    const script = command === "ffmpeg" ? pick(args) : null;
    const proc = script === null ? realSpawn(command, args, options) : script === "missing" ? realSpawn("no-such-ffmpeg", args, options) : realSpawn(process.execPath, ["-e", script], options);
    if (command === "ffmpeg") starts.push({ args, proc, at: Date.now() });
    return proc;
  };
  syncBuiltinESMExports();
  return starts;
}

export function realFfmpeg() {
  childProcess.spawn = realSpawn;
  syncBuiltinESMExports();
}

let number = 0;
/**
 * A channel with one item that began about a second ago (up to a minute ago just after midnight, because the
 * schedule starts at midnight) and stays on for most of a minute or longer.
 */
export function channelPlaying(streamUrl, { title = "Show", startedMsAgo = 1000 } = {}) {
  const sinceMidnight = Date.now() - new Date().setHours(0, 0, 0, 0);
  const durationMs = sinceMidnight > 60000 ? sinceMidnight - startedMsAgo : 86400000;
  const id = `ch-${++number}`;
  db.prepare("INSERT INTO media_sources (id, name, type, created_at) VALUES (?, 'S', 'local', 0)").run(`src-${id}`);
  db.prepare("INSERT INTO media_items (id, source_id, external_id, title, duration_ms, stream_url, added_at) VALUES (?, ?, 'x', ?, ?, ?, 0)").run(`item-${id}`, `src-${id}`, title, durationMs, streamUrl);
  db.prepare("INSERT INTO channels (id, number, name, epoch_ms, created_at) VALUES (?, ?, 'C', 0, 0)").run(id, number);
  db.prepare("INSERT INTO channel_items (id, channel_id, media_item_id, position) VALUES (?, ?, ?, 0)").run(`ci-${id}`, id, `item-${id}`);
  return db.prepare("SELECT * FROM channels WHERE id = ?").get(id);
}

/** Stands in for the viewer's connection. `reads: false` is a viewer that takes nothing. */
export function viewer({ reads = true } = {}) {
  const chunks = [];
  const res = new Writable({ write(chunk, _enc, done) { chunks.push(chunk); if (reads) done(); } });
  return Object.assign(res, { chunks, headersSent: false, setHeader() {}, status() { return this; } });
}

/** A test clip of two minutes, small and quick to make. */
export function makeClip(name, { size = "320x240", rate = 25, seconds = 120, audio = ["-ar", "44100", "-ac", "1"] } = {}) {
  const file = path.join(dataDir, name);
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc=s=${size}:r=${rate}:d=${seconds}`, "-f", "lavfi", "-i", `sine=d=${seconds}`, "-shortest", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", ...audio, file]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  return file;
}
