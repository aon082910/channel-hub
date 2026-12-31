import { spawn, ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { Channel } from "../types.js";
import { startItemFeed } from "./itemFeed.js";

const HLS_ROOT = path.join(os.tmpdir(), "channel-hub-hls");
const IDLE_TIMEOUT_MS = 3 * 60 * 1000;

interface Publisher {
  dir: string;
  muxer: ChildProcess;
  stopFeed: () => void;
  lastAccess: number;
}

const publishers = new Map<string, Publisher>();

function dirFor(channelId: string): string {
  return path.join(HLS_ROOT, channelId);
}

function startPublisher(channel: Channel): Publisher {
  const dir = dirFor(channel.id);
  fs.mkdirSync(dir, { recursive: true });

  const muxer = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    // The picture comes in at normal speed, so looking at 5 seconds of it first (the default) would take 5 seconds.
    "-analyzeduration", "1000000",
    "-f", "mpegts", "-i", "pipe:0",
    "-c", "copy",
    "-f", "hls",
    "-hls_time", "4",
    "-hls_list_size", "6",
    "-hls_flags", "delete_segments+append_list",
    path.join(dir, "playlist.m3u8"),
  ], { stdio: ["pipe", "ignore", "pipe"] });

  const stopFeed = startItemFeed(channel, muxer.stdin, { onEmpty: () => true });
  const publisher: Publisher = { dir, muxer, stopFeed, lastAccess: Date.now() };
  const onMuxerGone = () => {
    stopFeed(); // otherwise the item's ffmpeg waits for ever on a pipe nobody reads
    if (publishers.get(channel.id) === publisher) publishers.delete(channel.id); // a newer one may have taken its place
  };
  muxer.on("close", onMuxerGone);
  // Without these listeners a muxer that dies or does not start would end the whole server.
  muxer.on("error", onMuxerGone);
  muxer.stdin.on("error", onMuxerGone);
  muxer.stderr.resume(); // unread output would block ffmpeg

  publishers.set(channel.id, publisher);
  return publisher;
}

function stopPublisher(channelId: string) {
  const publisher = publishers.get(channelId);
  if (!publisher) return;
  publisher.stopFeed();
  publisher.muxer.stdin?.end();
  publisher.muxer.kill("SIGKILL");
  publishers.delete(channelId);
  fs.rm(publisher.dir, { recursive: true, force: true }, () => {});
}

setInterval(() => {
  const now = Date.now();
  for (const [channelId, publisher] of publishers) {
    if (now - publisher.lastAccess > IDLE_TIMEOUT_MS) stopPublisher(channelId);
  }
}, 30000).unref();

export async function buildHls(channel: Channel): Promise<string> {
  let publisher = publishers.get(channel.id);
  if (!publisher) publisher = startPublisher(channel);
  publisher.lastAccess = Date.now();

  const playlistPath = path.join(publisher.dir, "playlist.m3u8");
  const deadline = Date.now() + 20000; // a slow source or a small computer needs more than the usual 5 seconds
  while (Date.now() < deadline && publishers.get(channel.id) === publisher) {
    if (fs.existsSync(playlistPath) && fs.readFileSync(playlistPath, "utf8").includes(".ts")) {
      return publisher.dir;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Could not start HLS output for this channel");
}

export function stopAllHls(): void {
  for (const channelId of [...publishers.keys()]) stopPublisher(channelId);
}

export function activeHlsChannelIds(): string[] {
  return [...publishers.keys()];
}

export function hlsSegmentPath(channelId: string, file: string): string | null {
  const publisher = publishers.get(channelId);
  if (!publisher) return null;
  publisher.lastAccess = Date.now();
  if (!/^[\w.-]+\.(ts|m3u8)$/.test(file)) return null;
  return path.join(publisher.dir, file);
}
