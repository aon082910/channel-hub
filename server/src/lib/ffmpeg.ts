import { spawn, ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import type { Response } from "express";
import type { Channel, ScheduledItem } from "../types.js";
import { currentPlaybackPosition } from "./scheduler.js";
import { buildReturningSoonArgs } from "./filler.js";
import { recordViewerDelta } from "./health.js";
import { resolveStreamUrl } from "./streamUrl.js";

type ItemProcess = ChildProcessByStdio<null, Readable, Readable>;

const HW_ENCODER = process.env.HW_ENCODER; // "nvenc" | "vaapi" | "qsv" | "videotoolbox" | undefined for software

export function videoCodecArgs(): string[] {
  switch (HW_ENCODER) {
    case "nvenc":
      return ["-c:v", "h264_nvenc", "-preset", "p4"];
    case "vaapi":
      return ["-vaapi_device", "/dev/dri/renderD128", "-c:v", "h264_vaapi"];
    case "qsv":
      return ["-c:v", "h264_qsv"];
    case "videotoolbox":
      return ["-c:v", "h264_videotoolbox"];
    default:
      return ["-c:v", "libx264", "-preset", "veryfast"];
  }
}

function buildItemArgs(item: ScheduledItem, seekMs: number): string[] {
  if (item.synthetic?.kind === "returning_soon") {
    return buildReturningSoonArgs(item.synthetic.nextTitle, item.duration_ms / 1000, seekMs / 1000);
  }
  // sourceOffsetMs is where this scheduled airing starts within stream_url's file — nonzero for
  // a mid-show commercial-break segment, which shares its file with other segments of the same
  // program. A hard -t stop (not just relying on EOF) keeps every airing — split or not — ending
  // exactly on its scheduled boundary rather than drifting on probe-duration imprecision.
  const seekIntoFileMs = (item.sourceOffsetMs ?? 0) + seekMs;
  const seekArgs = seekIntoFileMs > 0 ? ["-ss", (seekIntoFileMs / 1000).toFixed(2)] : [];
  const remainingMs = item.duration_ms - seekMs;
  return [
    "-hide_banner",
    "-loglevel", "error",
    ...seekArgs,
    "-i", resolveStreamUrl(item),
    "-t", (Math.max(remainingMs, 100) / 1000).toFixed(2),
    ...videoCodecArgs(),
    "-c:a", "aac",
    "-b:a", "160k",
    "-f", "mpegts",
    "-mpegts_flags", "resend_headers",
    "pipe:1",
  ];
}

function spawnItemStream(item: ScheduledItem, seekMs: number): ItemProcess {
  return spawn("ffmpeg", buildItemArgs(item, seekMs), { stdio: ["ignore", "pipe", "pipe"] });
}

/**
 * Streams a channel as continuous MPEG-TS. Each time an item finishes, it re-resolves
 * "what should be playing right now" (via currentPlaybackPosition) rather than following a
 * precomputed index — this keeps playback correct across daypart/bumper boundaries and
 * self-corrects for any drift introduced by ffmpeg startup latency.
 */
export function streamChannel(channel: Channel, res: Response): void {
  let stopped = false;
  let countedViewer = false;
  res.setHeader("Content-Type", "video/mp2t");
  res.setHeader("Cache-Control", "no-cache");

  let currentProc: ItemProcess | null = null;

  const playNext = () => {
    if (stopped) return;
    const position = currentPlaybackPosition(channel);
    if (!position) {
      if (!res.headersSent) res.status(503).end("Channel has no playable content");
      else res.end();
      return;
    }

    if (!countedViewer) {
      countedViewer = true;
      recordViewerDelta(channel.id, 1);
    }

    currentProc = spawnItemStream(position.item, position.offsetMs);
    currentProc.stdout.on("data", (chunk) => {
      if (!stopped) res.write(chunk);
    });
    currentProc.stderr.on("data", () => {
      /* ffmpeg logs suppressed; loglevel=error keeps this quiet */
    });
    currentProc.on("close", () => {
      if (!stopped) playNext();
    });
    currentProc.on("error", () => {
      if (!stopped) playNext();
    });
  };

  res.on("close", () => {
    stopped = true;
    currentProc?.kill("SIGKILL");
    if (countedViewer) recordViewerDelta(channel.id, -1);
  });

  playNext();
}

export function spawnItemStreamForHls(item: ScheduledItem, seekMs: number): ItemProcess {
  return spawnItemStream(item, seekMs);
}
