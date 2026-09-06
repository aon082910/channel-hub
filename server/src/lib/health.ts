import { execFile } from "node:child_process";

const startedAt = Date.now();
const viewerCounts = new Map<string, number>();

export function recordViewerDelta(channelId: string, delta: number): void {
  const next = (viewerCounts.get(channelId) ?? 0) + delta;
  if (next <= 0) viewerCounts.delete(channelId);
  else viewerCounts.set(channelId, next);
}

export function viewerCountFor(channelId: string): number {
  return viewerCounts.get(channelId) ?? 0;
}

export function allViewerCounts(): Record<string, number> {
  return Object.fromEntries(viewerCounts.entries());
}

export function uptimeSeconds(): number {
  return Math.floor((Date.now() - startedAt) / 1000);
}

let ffmpegCheck: Promise<boolean> | null = null;
export function checkFfmpegAvailable(): Promise<boolean> {
  if (!ffmpegCheck) {
    ffmpegCheck = new Promise((resolve) => {
      execFile("ffmpeg", ["-version"], (err) => resolve(!err));
    });
  }
  return ffmpegCheck;
}
