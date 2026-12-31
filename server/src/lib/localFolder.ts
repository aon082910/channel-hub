import fs from "node:fs/promises";
import path from "node:path";
import type { MediaSource } from "../types.js";
import { probeDurationMs } from "./probe.js";

const VIDEO_EXT = new Set([".mp4", ".mkv", ".avi", ".mov", ".ts", ".m4v", ".webm"]);
const SXXEXX_PATTERN = /^(.*?)[\s._-]+[Ss](\d{1,2})[Ee](\d{1,3})\b/;

interface LocalScanResult {
  externalId: string;
  title: string;
  summary: string | null;
  genres: string[];
  rating: string | null;
  year: number | null;
  libraryName: string;
  durationMs: number;
  streamUrl: string;
  seriesTitle: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
}

async function walk(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (VIDEO_EXT.has(path.extname(entry.name).toLowerCase())) files.push(full);
  }
  return files;
}

// Best-effort "Show Name - S01E02 - Episode Title.mkv" style parsing; local files carry no
// real metadata otherwise. Returns nulls when the filename doesn't match the convention.
function parseSeriesFromFilename(baseName: string): { seriesTitle: string | null; seasonNumber: number | null; episodeNumber: number | null } {
  const match = SXXEXX_PATTERN.exec(baseName);
  if (!match) return { seriesTitle: null, seasonNumber: null, episodeNumber: null };
  const seriesTitle = match[1].replace(/[._]/g, " ").trim();
  return { seriesTitle: seriesTitle || null, seasonNumber: Number(match[2]), episodeNumber: Number(match[3]) };
}

export async function scanLocalFolder(source: MediaSource): Promise<LocalScanResult[]> {
  if (!source.root_path) throw new Error("Local source missing root_path");
  const files = await walk(source.root_path);
  const results: LocalScanResult[] = [];
  for (const file of files) {
    const durationMs = await probeDurationMs(file); // 0 when it cannot be read now: the file is there, so it is still reported
    const baseName = path.basename(file, path.extname(file));
    const series = parseSeriesFromFilename(baseName);
    results.push({
      externalId: file,
      title: baseName,
      summary: null,
      genres: [],
      rating: null,
      year: null,
      libraryName: path.basename(path.dirname(file)),
      durationMs,
      streamUrl: file,
      ...series,
    });
  }
  return results;
}
