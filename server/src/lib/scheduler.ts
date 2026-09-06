import { db } from "../db.js";
import type { Channel, ChannelDaypart, ChannelRule, MediaItem, ScheduledItem, SortMode } from "../types.js";
import { RATING_SCALE } from "../types.js";

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 16777619) >>> 0;
  }
  return h >>> 0;
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = seed || 1;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Groups episodes of the same series together in season/episode order (so a channel airs a
// show "in order" like appointment TV), while different series/movies still interleave with
// each other alphabetically by series/title. Items with no series metadata behave like movies.
function seriesOrder(items: MediaItem[]): MediaItem[] {
  const key = (item: MediaItem) => item.series_title ?? item.title;
  return [...items].sort((a, b) => {
    const ak = key(a);
    const bk = key(b);
    if (ak !== bk) return ak.localeCompare(bk);
    const seasonDiff = (a.season_number ?? 0) - (b.season_number ?? 0);
    if (seasonDiff !== 0) return seasonDiff;
    return (a.episode_number ?? 0) - (b.episode_number ?? 0);
  });
}

export function orderItems(items: MediaItem[], sortMode: SortMode, seed: number): MediaItem[] {
  if (sortMode === "shuffle") return seededShuffle(items, seed);
  if (sortMode === "series_order") return seriesOrder(items);
  if (sortMode === "round_robin") {
    const byLibrary = new Map<string, MediaItem[]>();
    for (const item of items) {
      const key = item.library_name ?? "default";
      if (!byLibrary.has(key)) byLibrary.set(key, []);
      byLibrary.get(key)!.push(item);
    }
    const buckets = [...byLibrary.values()];
    const interleaved: MediaItem[] = [];
    let remaining = true;
    let i = 0;
    while (remaining) {
      remaining = false;
      for (const bucket of buckets) {
        if (bucket[i]) {
          interleaved.push(bucket[i]);
          remaining = true;
        }
      }
      i++;
    }
    return interleaved;
  }
  return items;
}

function ratingRank(rating: string | null): number {
  if (!rating) return -1;
  return RATING_SCALE.indexOf(rating.toUpperCase());
}

function applyRuleFilters(items: MediaItem[], rule: ChannelRule): MediaItem[] {
  let filtered = items;
  if (rule.genres?.length) {
    const wanted = new Set(rule.genres.map((g) => g.toLowerCase()));
    filtered = filtered.filter((item) => (item.genres ?? "").toLowerCase().split(",").some((g) => wanted.has(g.trim())));
  }
  if (rule.maxRating) {
    const cap = ratingRank(rule.maxRating);
    filtered = filtered.filter((item) => {
      const rank = ratingRank(item.rating);
      return rank >= 0 && cap >= 0 && rank <= cap;
    });
  }
  return filtered;
}

function queryMediaItems(rule: ChannelRule, itemType: "program" | "bumper" = "program"): MediaItem[] {
  const clauses: string[] = ["item_type = @itemType"];
  const params: Record<string, string | number | null> = { itemType };

  if (rule.sourceIds?.length) {
    clauses.push(`source_id IN (${rule.sourceIds.map((_, i) => `@src${i}`).join(",")})`);
    rule.sourceIds.forEach((id, i) => (params[`src${i}`] = id));
  }
  if (rule.libraries?.length) {
    clauses.push(`library_name IN (${rule.libraries.map((_, i) => `@lib${i}`).join(",")})`);
    rule.libraries.forEach((lib, i) => (params[`lib${i}`] = lib));
  }
  if (rule.ratings?.length) {
    clauses.push(`rating IN (${rule.ratings.map((_, i) => `@rat${i}`).join(",")})`);
    rule.ratings.forEach((r, i) => (params[`rat${i}`] = r));
  }
  if (rule.addedWithinDays) {
    clauses.push(`added_at >= @sinceMs`);
    params.sinceMs = Date.now() - rule.addedWithinDays * 86400000;
  }
  if (rule.yearFrom) {
    clauses.push(`year >= @yearFrom`);
    params.yearFrom = rule.yearFrom;
  }
  if (rule.yearTo) {
    clauses.push(`year <= @yearTo`);
    params.yearTo = rule.yearTo;
  }

  const where = `WHERE ${clauses.join(" AND ")}`;
  const items = db.prepare(`SELECT * FROM media_items ${where}`).all(params) as unknown as MediaItem[];
  return applyRuleFilters(items, rule);
}

export function resolveChannelItems(channel: Channel): MediaItem[] {
  if (channel.mode === "manual") {
    return db
      .prepare(
        `SELECT mi.* FROM channel_items ci
         JOIN media_items mi ON mi.id = ci.media_item_id
         WHERE ci.channel_id = @channelId
         ORDER BY ci.position ASC`
      )
      .all({ channelId: channel.id }) as unknown as MediaItem[];
  }
  const rule: ChannelRule = channel.rule_json ? JSON.parse(channel.rule_json) : {};
  return queryMediaItems(rule, "program");
}

export function resolveDaypartItems(daypart: ChannelDaypart): MediaItem[] {
  if (daypart.mode === "manual") {
    return db
      .prepare(
        `SELECT mi.* FROM daypart_items di
         JOIN media_items mi ON mi.id = di.media_item_id
         WHERE di.daypart_id = @daypartId
         ORDER BY di.position ASC`
      )
      .all({ daypartId: daypart.id }) as unknown as MediaItem[];
  }
  const rule: ChannelRule = daypart.rule_json ? JSON.parse(daypart.rule_json) : {};
  return queryMediaItems(rule, "program");
}

function getBumperPool(channel: Channel): MediaItem[] {
  if (!channel.bumper_source_id) return [];
  return db
    .prepare(`SELECT * FROM media_items WHERE item_type = 'bumper' AND source_id = @sourceId ORDER BY title ASC`)
    .all({ sourceId: channel.bumper_source_id }) as unknown as MediaItem[];
}

function interleaveBumpers(programs: MediaItem[], channel: Channel, seed: number): MediaItem[] {
  const every = channel.bumper_every_n;
  if (!every || every <= 0) return programs;
  const bumpers = getBumperPool(channel);
  if (!bumpers.length) return programs;

  const ordered = seededShuffle(bumpers, seed);
  const result: MediaItem[] = [];
  let bumperIdx = 0;
  programs.forEach((program, i) => {
    result.push(program);
    if ((i + 1) % every === 0) {
      result.push(ordered[bumperIdx % ordered.length]);
      bumperIdx++;
    }
  });
  return result;
}

function listDayparts(channelId: string): ChannelDaypart[] {
  return db
    .prepare(`SELECT * FROM channel_dayparts WHERE channel_id = @channelId ORDER BY priority DESC`)
    .all({ channelId }) as unknown as ChannelDaypart[];
}

function dayBitFor(date: Date): number {
  return 1 << date.getDay(); // 0 = Sunday ... 6 = Saturday
}

function minuteOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function findActiveDaypart(dayparts: ChannelDaypart[], ms: number): ChannelDaypart | null {
  const date = new Date(ms);
  const bit = dayBitFor(date);
  const minute = minuteOfDay(date);
  for (const dp of dayparts) {
    if ((dp.days_mask & bit) === 0) continue;
    if (minute >= dp.start_minute && minute < dp.end_minute) return dp;
  }
  return null;
}

function nextBoundaryMinute(dayparts: ChannelDaypart[], ms: number): number {
  const date = new Date(ms);
  const bit = dayBitFor(date);
  const minute = minuteOfDay(date);
  let next = 1440;
  for (const dp of dayparts) {
    if ((dp.days_mask & bit) === 0) continue;
    if (dp.start_minute > minute && dp.start_minute < next) next = dp.start_minute;
    if (dp.end_minute > minute && dp.end_minute < next) next = dp.end_minute;
  }
  return next;
}

function returningSoonItem(nextTitle: string, durationMs: number): MediaItem {
  return {
    id: "synthetic-returning-soon",
    source_id: "",
    external_id: "",
    title: "Returning Soon",
    summary: null,
    genres: null,
    rating: null,
    year: null,
    library_name: null,
    duration_ms: durationMs,
    stream_url: "synthetic://returning-soon",
    added_at: 0,
    item_type: "bumper",
    series_title: null,
    season_number: null,
    episode_number: null,
  };
}

interface PlayableUnit {
  mediaItem: MediaItem;
  durationMs: number;
  sourceOffsetMs: number;
}

// Splits a program into segments with a bumper break between them, so long content gets
// commercial breaks partway through — not just a bumper between one program and the next.
// Non-program items (bumpers themselves) and channels without mid_break_minutes set pass
// through unchanged as a single unit.
function expandWithMidBreaks(item: MediaItem, channel: Channel, seed: number): PlayableUnit[] {
  const intervalMs = (channel.mid_break_minutes ?? 0) * 60000;
  if (item.item_type !== "program" || !intervalMs || item.duration_ms <= intervalMs) {
    return [{ mediaItem: item, durationMs: item.duration_ms, sourceOffsetMs: 0 }];
  }

  const breakPool = getBumperPool(channel);
  const units: PlayableUnit[] = [];
  let offset = 0;
  let breakIdx = hashString(`${item.id}:midbreak:${seed}`);

  while (offset < item.duration_ms) {
    const segLen = Math.min(intervalMs, item.duration_ms - offset);
    units.push({ mediaItem: item, durationMs: segLen, sourceOffsetMs: offset });
    offset += segLen;
    if (offset < item.duration_ms && breakPool.length) {
      const bumper = breakPool[breakIdx % breakPool.length];
      units.push({ mediaItem: bumper, durationMs: bumper.duration_ms, sourceOffsetMs: 0 });
      breakIdx++;
    }
  }
  return units;
}

function buildPoolForSegment(
  channel: Channel,
  daypart: ChannelDaypart | null,
  seed: number
): MediaItem[] {
  const base = daypart ? resolveDaypartItems(daypart) : resolveChannelItems(channel);
  const sortMode = daypart ? daypart.sort_mode : channel.sort_mode;
  const ordered = orderItems(base, sortMode, seed);
  return interleaveBumpers(ordered, channel, seed);
}

const MAX_TIMELINE_ITEMS = 5000;
// itemAtTime (stopAtMs set) needs to walk however many items it takes to reach "now", which for
// an unusually dense catalog (many very short items) could exceed MAX_TIMELINE_ITEMS well before
// covering a 6h lookback — so that path gets a much larger, time-bounded-in-practice cap instead.
const MAX_TIMELINE_ITEMS_SEEKING = 200000;

/**
 * Builds the schedule from fromMs up to toMs. When stopAtMs is given (used by itemAtTime), the
 * walk halts as soon as an item covering or passing that timestamp has been emitted — so a
 * dense catalog (many short items) can't burn the whole MAX_TIMELINE_ITEMS budget before ever
 * reaching "now" and make live playback report "no content" despite the pool being non-empty.
 */
export function buildTimelineWindow(channel: Channel, fromMs: number, toMs: number, stopAtMs?: number): ScheduledItem[] {
  const dayparts = listDayparts(channel.id);
  const result: ScheduledItem[] = [];
  let cursor = fromMs;
  let iterations = 0;
  let reachedStopPoint = false;
  const maxItems = stopAtMs !== undefined ? MAX_TIMELINE_ITEMS_SEEKING : MAX_TIMELINE_ITEMS;

  while (cursor < toMs && iterations++ < maxItems && !reachedStopPoint) {
    const daypart = findActiveDaypart(dayparts, cursor);
    const dayStart = startOfLocalDay(cursor);
    // The pool cycle must be anchored to a fixed reference (this segment's true start), not to
    // whatever fromMs a particular caller happened to pass in — otherwise itemAtTime (which
    // looks back 6h to find "now") and upcomingItems (which starts exactly at "now") reconstruct
    // different phases of the same loop whenever one cycle length doesn't evenly divide 6h, and
    // the guide silently disagrees with what's actually airing. So every walk always starts at
    // the segment's real beginning and discards whatever falls before fromMs, rather than
    // starting the pool cycle fresh at fromMs itself.
    const segmentStartMs = daypart ? dayStart + daypart.start_minute * 60000 : dayStart;
    const segmentEndMs = daypart ? dayStart + daypart.end_minute * 60000 : dayStart + nextBoundaryMinute(dayparts, cursor) * 60000;

    const daySeedKey = `${daypart?.id ?? "default:" + channel.id}:${new Date(cursor).toDateString()}`;
    const seed = hashString(daySeedKey);
    const pool = buildPoolForSegment(channel, daypart, seed);

    if (!pool.length) {
      cursor = Math.max(segmentEndMs, cursor + 60000); // no content for this slot; skip ahead a minute at a time
      continue;
    }

    const useBumperTiling = channel.pad_to_slot && (channel.filler_style === "bumpers" || channel.filler_style === "both");
    const useReturningSoon = channel.pad_to_slot && (channel.filler_style === "returning_soon" || channel.filler_style === "both");
    const fillerPool = useBumperTiling ? getBumperPool(channel) : [];

    let t = segmentStartMs;
    let idx = seed % pool.length;
    let pendingUnits: PlayableUnit[] = [];
    let innerIterations = 0;
    const segmentStartBeforeLoop = t;
    while (t < segmentEndMs && t < toMs) {
      // Fast-forwarding through units that air entirely before fromMs (to keep idx/t correctly
      // phased for what comes after) still needs a bound, independent of result.length, since
      // none of this phase pushes into result at all.
      if (innerIterations++ > MAX_TIMELINE_ITEMS_SEEKING) {
        reachedStopPoint = true; // safety valve against a pathological catalog; real content never hits this
        break;
      }
      if (pendingUnits.length === 0) {
        pendingUnits = expandWithMidBreaks(pool[idx % pool.length], channel, seed);
      }
      const unit = pendingUnits[0];
      const remaining = segmentEndMs - t;

      // Would this unit overshoot the slot boundary? Pad the gap with filler instead, so the
      // next segment (or daypart) starts exactly on time, the way real broadcast blocks do.
      if (channel.pad_to_slot && unit.durationMs > remaining) {
        let fillerCursor = t;
        if (fillerPool.length) {
          let fi = hashString(`${daySeedKey}:filler`);
          let guard = 0;
          while (segmentEndMs - fillerCursor > 0 && guard++ < 200) {
            const filler = fillerPool[fi % fillerPool.length];
            if (filler.duration_ms > segmentEndMs - fillerCursor) break; // doesn't fit another bumper
            if (fillerCursor + filler.duration_ms > fromMs) result.push({ ...filler, startMs: fillerCursor });
            fillerCursor += filler.duration_ms;
            fi++;
            if (result.length >= maxItems) break;
          }
        }
        // Whatever's left after bumper tiling (or the whole gap, if filler_style is
        // returning_soon or no bumper pool is configured) becomes one exact-fit synthetic clip.
        const leftoverMs = segmentEndMs - fillerCursor;
        if (useReturningSoon && leftoverMs > 0 && segmentEndMs > fromMs) {
          result.push({
            ...returningSoonItem(unit.mediaItem.title, leftoverMs),
            startMs: fillerCursor,
            synthetic: { kind: "returning_soon", nextTitle: unit.mediaItem.title },
          });
        }
        t = segmentEndMs; // snap to the boundary regardless of any unfillable leftover; idx stays
        break;              // put so the same (unfinished) pool item is retried fresh next time
      }

      pendingUnits.shift();
      // Only emit units that overlap or follow fromMs — earlier ones exist purely to keep the
      // pool cycle correctly phased (see the comment above segmentStartMs).
      if (t + unit.durationMs > fromMs) {
        result.push({
          ...unit.mediaItem,
          duration_ms: unit.durationMs,
          sourceOffsetMs: unit.sourceOffsetMs || undefined,
          startMs: t,
        });
      }
      t += unit.durationMs;
      if (pendingUnits.length === 0) idx++; // finished every unit of this pool item — advance
      if (stopAtMs !== undefined && t > stopAtMs) {
        reachedStopPoint = true;
        break;
      }
      if (result.length >= maxItems) break;
    }
    cursor = t > segmentStartBeforeLoop ? t : segmentEndMs;
    if (result.length >= maxItems) break;
  }

  return result;
}

export interface PlaybackPosition {
  item: ScheduledItem;
  offsetMs: number;
  remainingMs: number;
}

export function itemAtTime(channel: Channel, ms: number): ScheduledItem | null {
  // buildTimelineWindow always internally walks from the segment's true start and discards
  // anything before fromMs to keep phase correct (see the comment on segmentStartMs), so there's
  // no need to look backward from ms here — a small forward window plus stopAtMs is enough.
  const window = buildTimelineWindow(channel, ms, ms + 3600000, ms);
  return window.find((item) => ms >= item.startMs && ms < item.startMs + item.duration_ms) ?? null;
}

export function currentPlaybackPosition(channel: Channel, now: number = Date.now()): PlaybackPosition | null {
  const item = itemAtTime(channel, now);
  if (!item) return null;
  const offsetMs = now - item.startMs;
  return { item, offsetMs, remainingMs: item.duration_ms - offsetMs };
}

export function upcomingItems(channel: Channel, windowMs: number, now: number = Date.now()): ScheduledItem[] {
  return buildTimelineWindow(channel, now, now + windowMs);
}
