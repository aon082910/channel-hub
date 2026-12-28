import { spawn, ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { Channel, ScheduledItem } from "../types.js";
import { currentPlaybackPosition } from "./scheduler.js";
import { videoCodecArgs } from "./ffmpeg.js";
import { buildReturningSoonArgs } from "./filler.js";
import { resolveStreamUrl } from "./streamUrl.js";

function itemFeedArgs(item: ScheduledItem, seekMs: number): string[] {
  if (item.synthetic?.kind === "returning_soon") {
    return buildReturningSoonArgs(item.synthetic.nextTitle, item.duration_ms / 1000, seekMs / 1000);
  }
  const seekIntoFileMs = (item.sourceOffsetMs ?? 0) + seekMs;
  const seekArgs = seekIntoFileMs > 0 ? ["-ss", (seekIntoFileMs / 1000).toFixed(2)] : [];
  const remainingMs = item.duration_ms - seekMs;
  return [
    "-hide_banner", "-loglevel", "error",
    ...seekArgs,
    "-i", resolveStreamUrl(item),
    "-t", (Math.max(remainingMs, 100) / 1000).toFixed(2),
    ...videoCodecArgs(),
    "-c:a", "aac", "-b:a", "160k",
    "-f", "mpegts", "pipe:1",
  ];
}

const HLS_ROOT = path.join(os.tmpdir(), "channel-hub-hls");
const IDLE_TIMEOUT_MS = 3 * 60 * 1000;

interface Publisher {
  dir: string;
  muxer: ChildProcess;
  itemProc: ChildProcess | null;
  stopped: boolean;
  lastAccess: number;
}

const publishers = new Map<string, Publisher>();

function dirFor(channelId: string): string {
  return path.join(HLS_ROOT, channelId);
}

function startItemFeed(channel: Channel, publisher: Publisher) {
  const feedNext = () => {
    if (publisher.stopped) return;
    const position = currentPlaybackPosition(channel);
    if (!position) {
      setTimeout(feedNext, 5000);
      return;
    }
    const proc = spawn("ffmpeg", itemFeedArgs(position.item, position.offsetMs), { stdio: ["ignore", "pipe", "pipe"] });

    publisher.itemProc = proc;
    proc.stdout.on("data", (chunk) => {
      if (!publisher.stopped && !publisher.muxer.stdin?.destroyed) {
        publisher.muxer.stdin?.write(chunk);
      }
    });
    proc.on("close", () => {
      if (!publisher.stopped) feedNext();
    });
    proc.on("error", () => {
      if (!publisher.stopped) setTimeout(feedNext, 2000);
    });
  };
  feedNext();
}

function startPublisher(channel: Channel): Publisher {
  const dir = dirFor(channel.id);
  fs.mkdirSync(dir, { recursive: true });

  const muxer = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-f", "mpegts", "-i", "pipe:0",
    "-c", "copy",
    "-f", "hls",
    "-hls_time", "4",
    "-hls_list_size", "6",
    "-hls_flags", "delete_segments+append_list",
    path.join(dir, "playlist.m3u8"),
  ], { stdio: ["pipe", "ignore", "pipe"] });

  const publisher: Publisher = { dir, muxer, itemProc: null, stopped: false, lastAccess: Date.now() };
  muxer.on("close", () => {
    publisher.stopped = true;
    publishers.delete(channel.id);
  });

  startItemFeed(channel, publisher);
  publishers.set(channel.id, publisher);
  return publisher;
}

function stopPublisher(channelId: string) {
  const publisher = publishers.get(channelId);
  if (!publisher) return;
  publisher.stopped = true;
  publisher.itemProc?.kill("SIGKILL");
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
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (fs.existsSync(playlistPath) && fs.readFileSync(playlistPath, "utf8").includes(".ts")) {
      return publisher.dir;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out starting HLS output for this channel");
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
