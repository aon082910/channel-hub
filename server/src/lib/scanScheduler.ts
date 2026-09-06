import { CronJob } from "cron";
import { db } from "../db.js";
import { scanSource } from "./scan.js";
import type { MediaSource } from "../types.js";

const jobs = new Map<string, CronJob>();

async function runScan(sourceId: string) {
  const source = db.prepare("SELECT * FROM media_sources WHERE id = ?").get(sourceId) as unknown as MediaSource | undefined;
  if (!source) return;
  try {
    await scanSource(source);
    db.prepare("UPDATE media_sources SET last_scanned_at = ? WHERE id = ?").run(Date.now(), sourceId);
    console.log(`Auto-rescan complete for source "${source.name}"`);
  } catch (err) {
    console.warn(`Auto-rescan failed for source "${source.name}":`, (err as Error).message);
  }
}

export function unscheduleSource(sourceId: string): void {
  jobs.get(sourceId)?.stop();
  jobs.delete(sourceId);
}

export function scheduleSource(source: MediaSource): void {
  unscheduleSource(source.id);
  if (!source.scan_cron) return;
  try {
    const job = new CronJob(source.scan_cron, () => runScan(source.id), null, true);
    jobs.set(source.id, job);
  } catch (err) {
    console.warn(`Invalid scan_cron "${source.scan_cron}" for source "${source.name}":`, (err as Error).message);
  }
}

export function initScanSchedules(): void {
  const sources = db.prepare("SELECT * FROM media_sources WHERE scan_cron IS NOT NULL").all() as unknown as MediaSource[];
  for (const source of sources) scheduleSource(source);
  if (sources.length) console.log(`Scheduled auto-rescan for ${sources.length} source(s).`);
}
