import type { Writable } from "node:stream";
import type { Response } from "express";
import type { Channel } from "../types.js";
import { currentPlaybackPosition } from "./scheduler.js";
import { spawnItemStream } from "./ffmpeg.js";
import { recordViewerDelta } from "./health.js";

const EMPTY_RETRY_MS = 5000;

export interface ItemFeedOptions {
  /** Called when an item starts. */
  onItem?: () => void;
  /** Called when nothing is on the schedule. Return true to look again later, false to end the feed. */
  onEmpty: () => boolean;
}

/**
 * Writes a channel to `dest` as continuous MPEG-TS, one ffmpeg per item. Each time an item finishes, it
 * re-resolves "what should be playing right now" (via currentPlaybackPosition) rather than following a
 * precomputed index: this keeps playback correct across daypart/bumper boundaries and self-corrects for any
 * drift introduced by ffmpeg startup latency. ffmpeg reads at normal speed (-re) and is held back when `dest`
 * is slow, so no video piles up in memory. Returns a function that stops the feed.
 */
export function startItemFeed(channel: Channel, dest: Writable, options: ItemFeedOptions): () => void {
  let stopped = false;
  let proc: ReturnType<typeof spawnItemStream> | null = null;
  let timer: NodeJS.Timeout | undefined;

  const playNext = () => {
    if (stopped) return;
    const position = currentPlaybackPosition(channel);
    if (!position) {
      if (options.onEmpty()) timer = setTimeout(playNext, EMPTY_RETRY_MS);
      return;
    }
    options.onItem?.();

    const current = spawnItemStream(position.item, position.offsetMs);
    proc = current;
    current.stdout.pipe(dest, { end: false });
    current.stderr.resume(); // loglevel=error keeps this quiet; unread output would block ffmpeg

    // A failed start gives both "error" and "close": go on only once.
    let ended = false;
    const onEnd = () => {
      if (ended) return;
      ended = true;
      playNext();
    };
    current.on("close", onEnd);
    current.on("error", onEnd);
  };

  playNext();
  return () => {
    stopped = true;
    clearTimeout(timer);
    proc?.stdout.unpipe(dest); // the caller may end `dest` now, and a last piece must not follow
    proc?.kill("SIGKILL");
  };
}

/** Streams a channel to one viewer as continuous MPEG-TS. */
export function streamChannel(channel: Channel, res: Response): void {
  let countedViewer = false;
  res.setHeader("Content-Type", "video/mp2t");
  res.setHeader("Cache-Control", "no-cache");

  const stop = startItemFeed(channel, res, {
    onItem: () => {
      if (countedViewer) return;
      countedViewer = true;
      recordViewerDelta(channel.id, 1);
    },
    onEmpty: () => {
      if (!res.headersSent) res.status(503).end("Channel has no playable content");
      else res.end();
      return false;
    },
  });

  res.on("close", () => {
    stop();
    if (countedViewer) recordViewerDelta(channel.id, -1);
  });
}
