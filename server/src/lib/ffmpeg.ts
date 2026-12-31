import { spawn, ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import type { ScheduledItem } from "../types.js";
import { KEYFRAME_ARGS, videoCodecArgs } from "./encoding.js";
import { buildReturningSoonArgs } from "./filler.js";
import { resolveStreamUrl } from "./streamUrl.js";

type ItemProcess = ChildProcessByStdio<null, Readable, Readable>;

function buildItemArgs(item: ScheduledItem, seekMs: number, lengthMs: number): string[] {
  if (item.synthetic?.kind === "returning_soon") {
    return buildReturningSoonArgs(item.synthetic.nextTitle, item.duration_ms / 1000, seekMs / 1000, lengthMs / 1000);
  }
  // sourceOffsetMs is where this scheduled airing starts within stream_url's file — nonzero for
  // a mid-show commercial-break segment, which shares its file with other segments of the same
  // program. A hard -t stop (not just relying on EOF) keeps every airing — split or not — ending
  // exactly on its scheduled boundary rather than drifting on probe-duration imprecision.
  const seekIntoFileMs = (item.sourceOffsetMs ?? 0) + seekMs;
  const seekArgs = seekIntoFileMs > 0 ? ["-ss", (seekIntoFileMs / 1000).toFixed(2)] : [];
  return [
    "-hide_banner",
    "-loglevel", "error",
    ...seekArgs,
    "-re", // read at normal speed: this is live TV, not a conversion
    "-i", resolveStreamUrl(item),
    "-t", (Math.max(lengthMs, 100) / 1000).toFixed(2),
    ...videoCodecArgs(),
    ...KEYFRAME_ARGS,
    "-c:a", "aac",
    "-b:a", "160k",
    "-f", "mpegts",
    "-mpegts_flags", "resend_headers",
    "pipe:1",
  ];
}

/** Plays `lengthMs` of an item, from `seekMs` after its start. */
export function spawnItemStream(item: ScheduledItem, seekMs: number, lengthMs: number): ItemProcess {
  return spawn("ffmpeg", buildItemArgs(item, seekMs, lengthMs), { stdio: ["ignore", "pipe", "pipe"] });
}
