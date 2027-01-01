// Main-path tests: dashboard login, media source and channel create/read/update/delete,
// a channel's schedule, the tuner and guide routes, and the stream token check.
// Spawns the real server (via tsx) on a temp data folder. No test starts ffmpeg or calls a media server.
// Run: npm test --workspace server
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = fs.existsSync(path.join(serverDir, "node_modules", "tsx", "dist", "cli.mjs"))
  ? path.join(serverDir, "node_modules", "tsx", "dist", "cli.mjs")
  : path.join(serverDir, "..", "node_modules", "tsx", "dist", "cli.mjs");
// security.test.mjs uses 18700-18999; node --test runs files in parallel, so stay clear of it.
const PORT = 19700 + Math.floor(Math.random() * 280);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "channelhub-main-"));
const ADMIN = { user: "admin", pass: "test-admin-pass" };
const STREAM_TOKEN = "test-stream-token";
const auth = { authorization: "Basic " + Buffer.from(`${ADMIN.user}:${ADMIN.pass}`).toString("base64") };
let proc;

async function api(method, url, { body, headers = auth } = {}) {
  const r = await fetch(BASE + url, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
}

test.before(async () => {
  proc = spawn(process.execPath, [tsx, "src/index.ts"], {
    cwd: serverDir,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_USER: ADMIN.user, ADMIN_PASSWORD: ADMIN.pass, STREAM_TOKEN, DISABLE_SSDP: "true" },
    stdio: process.env.TEST_VERBOSE ? "inherit" : "ignore",
  });
  for (let i = 0; i < 240; i++) {
    try { const r = await fetch(BASE + "/api/health", { headers: auth }); if (r.status < 500) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("server did not start");
});
test.after(() => proc.kill());

test("dashboard API needs basic auth; tuner discovery does not", async () => {
  for (const url of ["/api/channels", "/api/media-sources", "/api/catalog", "/api/config/stream-token"]) {
    assert.equal((await api("GET", url, { headers: {} })).status, 401, url);
    assert.equal((await api("GET", url)).status, 200, url);
  }
  assert.equal((await api("POST", "/api/channels", { headers: { "content-type": "application/json" }, body: { number: 1, name: "x" } })).status, 401);
  assert.equal((await api("GET", "/discover.json", { headers: {} })).status, 200);
  assert.equal((await api("GET", "/lineup_status.json", { headers: {} })).status, 200);
});

test("media source create, list, update and delete; the token is never sent back", async () => {
  assert.equal((await api("POST", "/api/media-sources", { body: { name: "No type" } })).status, 400);
  const c = await api("POST", "/api/media-sources", { body: { name: "Jelly", type: "jellyfin", base_url: "http://jf.invalid:8096", token: "jf-secret-token" } });
  assert.equal(c.status, 201, c.text);
  assert.equal(c.json.hasToken, true);
  assert.equal("token" in c.json, false);
  const id = c.json.id;

  const list = await api("GET", "/api/media-sources");
  assert.deepEqual(list.json.map((s) => s.name), ["Jelly"]);
  assert.doesNotMatch(list.text, /jf-secret-token/);

  const u = await api("PATCH", `/api/media-sources/${id}`, { body: { name: "Jellyfin Home" } });
  assert.equal(u.status, 200);
  assert.equal(u.json.name, "Jellyfin Home");
  assert.equal(u.json.hasToken, true, "a rename keeps the saved token");
  assert.equal((await api("PATCH", "/api/media-sources/nope", { body: { name: "x" } })).status, 404);

  assert.equal((await api("DELETE", `/api/media-sources/${id}`)).status, 204);
  assert.deepEqual((await api("GET", "/api/media-sources")).json, []);
});

test("channel create, list, update and delete", async () => {
  assert.equal((await api("POST", "/api/channels", { body: { name: "No number" } })).status, 400);
  const a = await api("POST", "/api/channels", { body: { number: 20, name: "Movies" } });
  assert.equal(a.status, 201, a.text);
  const b = await api("POST", "/api/channels", { body: { number: 3, name: "Cartoons" } });
  assert.equal(b.status, 201);

  const list = await api("GET", "/api/channels");
  assert.deepEqual(list.json.map((c) => [c.number, c.name]), [[3, "Cartoons"], [20, "Movies"]], "sorted by number");

  const u = await api("PATCH", `/api/channels/${a.json.id}`, { body: { name: "Movie Night", sort_mode: "shuffle" } });
  assert.equal(u.status, 200);
  assert.equal(u.json.name, "Movie Night");
  assert.equal(u.json.number, 20, "number is not changed by a rename");

  assert.equal((await api("DELETE", `/api/channels/${a.json.id}`)).status, 204);
  assert.equal((await api("PATCH", `/api/channels/${a.json.id}`, { body: { name: "x" } })).status, 404);
  assert.deepEqual((await api("GET", "/api/channels")).json.map((c) => c.name), ["Cartoons"]);
  await api("DELETE", `/api/channels/${b.json.id}`);
});

let channelId;

test("a manual channel plays its items in order and shows in the catalog", async () => {
  const src = await api("POST", "/api/media-sources", { body: { name: "Local", type: "local", root_path: "/media" } });
  assert.equal(src.status, 201);
  const now = Date.now();
  const items = ["Pilot", "Second"].map((title, i) => ({
    id: `item-${i}`, source_id: src.json.id, external_id: String(i), title, duration_ms: 30 * 60000,
    stream_url: `/media/${title}.mkv`, added_at: now,
  }));
  // Media items normally come from a scan (which needs ffprobe or a media server); load them through import instead.
  const imp = await api("POST", "/api/config/import", { body: { tables: { media_items: items } } });
  assert.equal(imp.status, 200, imp.text);

  const cat = await api("GET", "/api/catalog?q=Pilot");
  assert.equal(cat.status, 200);
  assert.deepEqual(cat.json.items.map((i) => i.title), ["Pilot"]);
  assert.equal(cat.json.items[0].source_name, "Local");

  const ch = await api("POST", "/api/channels", { body: { number: 7, name: "Series", item_ids: ["item-0", "item-1"] } });
  assert.equal(ch.status, 201);
  channelId = ch.json.id;

  const n = await api("GET", `/api/channels/${channelId}/now`);
  assert.equal(n.status, 200, n.text);
  // The schedule is anchored to the start of the local day with a date-seeded start index,
  // so which item is on now depends on the clock. Check what does not: one of the channel's
  // items is playing, and the two items take turns in the upcoming list.
  assert.ok(["Pilot", "Second"].includes(n.json.now.item.title), n.text);
  assert.ok(n.json.now.remainingMs > 0 && n.json.now.remainingMs <= 30 * 60000);
  const up = n.json.upcoming.map((i) => i.title);
  assert.ok(up.length >= 4, n.text);
  // The order starts anew each local day, so the same item may play on both sides of midnight.
  const day = (item) => new Date(item.startMs).toDateString();
  for (let i = 1; i < up.length; i++) {
    if (day(n.json.upcoming[i]) === day(n.json.upcoming[i - 1])) assert.notEqual(up[i], up[i - 1], "sequential channel alternates its two items");
  }
  assert.deepEqual([...new Set(up)].sort(), ["Pilot", "Second"]);
  assert.equal((await api("GET", "/api/channels/nope/now")).status, 404);

  assert.equal((await api("PUT", `/api/channels/${channelId}/items`, { body: { item_ids: "x" } })).status, 400);
  assert.equal((await api("PUT", `/api/channels/${channelId}/items`, { body: { item_ids: ["item-1"] } })).status, 204);
  assert.equal((await api("GET", `/api/channels/${channelId}/now`)).json.now.item.title, "Second");
});

test("guide routes list the channel and carry the stream token", async () => {
  const lineup = await api("GET", "/lineup.json", { headers: {} });
  assert.equal(lineup.status, 200);
  assert.equal(lineup.json.length, 1);
  assert.equal(lineup.json[0].GuideName, "Series");
  assert.match(lineup.json[0].URL, new RegExp(`/stream/${channelId}\\?token=${STREAM_TOKEN}$`));

  const m3u = await api("GET", "/playlist.m3u", { headers: {} });
  assert.match(m3u.text, /^#EXTM3U/);
  assert.match(m3u.text, /Series/);
  assert.match(m3u.text, new RegExp(`token=${STREAM_TOKEN}`));
  // They carry the token, so other websites cannot read them (CORS).
  for (const url of ["/playlist.m3u", "/lineup.json"]) {
    const r = await fetch(BASE + url, { headers: { origin: "https://evil.example" } });
    assert.equal(r.headers.get("access-control-allow-origin"), null, url);
  }

  const epg = await api("GET", "/epg.xml", { headers: {} });
  assert.match(epg.text, /<tv[\s>]/);
  assert.match(epg.text, /Pilot|Second/);

  assert.equal((await api("GET", "/api/config/stream-token")).json.token, STREAM_TOKEN);
});

test("stream and HLS routes refuse a missing or wrong stream token", async () => {
  for (const url of [`/stream/${channelId}`, `/stream/${channelId}?token=wrong`, `/hls/${channelId}/playlist.m3u8`, `/hls/${channelId}/playlist.m3u8?token=wrong`]) {
    assert.equal((await api("GET", url, { headers: {} })).status, 401, url);
  }
  // With the right token the check passes; an unknown channel then gives 404 without starting ffmpeg.
  assert.equal((await api("GET", `/stream/nope?token=${STREAM_TOKEN}`, { headers: {} })).status, 404);
});
