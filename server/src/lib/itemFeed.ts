import type { Writable } from "node:stream";
import type { Response } from "express";
import type { Channel, ScheduledItem } from "../types.js";
import { currentPlaybackPosition, itemAtTime } from "./scheduler.js";
import { spawnItemStream } from "./ffmpeg.js";
import { recordViewerDelta } from "./health.js";

const EMPTY_RETRY_MS = 5000;
const EARLY_MS = 1000; // ending this much before its time is a failure, less is only rounding
const MAX_FAILURES = 3;
const RETRY_MS = 1000;
const FILLER_MS = 60000;
const FILLER_RETRY_MS = 10000;

/** What to show instead of an item that cannot be played: a minute of "returns in", then the item is tried again. */
function standIn(channel: Channel, item: ScheduledItem): ScheduledItem {
  const next = itemAtTime(channel, item.startMs + item.duration_ms);
  return { ...item, synthetic: { kind: "returning_soon", nextTitle: next?.title ?? item.title } };
}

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
  let airing = ""; // the item on air, and how often it failed
  let failures = 0;

  const playNext = () => {
    if (stopped) return;
    const position = currentPlaybackPosition(channel);
    if (!position) {
      if (options.onEmpty()) timer = setTimeout(playNext, EMPTY_RETRY_MS);
      return;
    }
    options.onItem?.();

    const { item, offsetMs, remainingMs } = position;
    if (airing !== `${item.id}@${item.startMs}`) {
      airing = `${item.id}@${item.startMs}`;
      failures = 0;
    }
    const replaced = failures >= MAX_FAILURES;
    const lengthMs = replaced ? Math.min(remainingMs, FILLER_MS) : remainingMs;
    const startedAt = Date.now();
    const dueAt = startedAt + lengthMs;

    const current = replaced
      ? spawnItemStream(standIn(channel, item), offsetMs, lengthMs)
      : spawnItemStream(item, offsetMs, lengthMs);
    proc = current;
    current.stdout.pipe(dest, { end: false });
    current.stderr.resume(); // loglevel=error keeps this quiet; unread output would block ffmpeg

    // A failed start gives both "error" and "close": go on only once.
    let ended = false;
    const onEnd = () => {
      if (ended || stopped) return;
      ended = true;
      const leftMs = Math.max(0, dueAt - Date.now());
      if (leftMs <= EARLY_MS) {
        if (replaced) failures = MAX_FAILURES - 1; // one more try for the item itself
        timer = setTimeout(playNext, leftMs);
        return;
      }
      // Ended too early: a missing file, a dead source, an encoder that does not start. Starting it again at
      // once would keep a CPU core busy for every viewer until the item is over.
      // A break after a good minute is a new problem, not one more of the last.
      failures = Date.now() - startedAt > FILLER_MS ? 1 : failures + 1;
      const waitMs = replaced ? FILLER_RETRY_MS : failures < MAX_FAILURES ? failures * RETRY_MS : 0;
      timer = setTimeout(playNext, Math.min(waitMs, leftMs));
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
