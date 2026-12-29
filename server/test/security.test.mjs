// Spawns the real server (via tsx) on a temp data folder. Run: npm test --workspace server
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = fs.existsSync(path.join(serverDir, "node_modules", "tsx", "dist", "cli.mjs"))
  ? path.join(serverDir, "node_modules", "tsx", "dist", "cli.mjs")
  : path.join(serverDir, "..", "node_modules", "tsx", "dist", "cli.mjs");
const PORT = 18700 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "channelhub-"));
const ADMIN = { user: "admin", pass: "pa:ss:word" };
const auth = { authorization: "Basic " + Buffer.from(`${ADMIN.user}:${ADMIN.pass}`).toString("base64") };
let proc;

// Seed a database the way an older version left it: a Plex source plus an item whose stream_url holds the token.
function seed() {
  const db = new DatabaseSync(path.join(dataDir, "channelhub.db"));
  return db;
}

async function api(method, url, { body, headers = auth } = {}) {
  const r = await fetch(BASE + url, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
}

function start() {
  proc = spawn(process.execPath, [tsx, "src/index.ts"], {
    cwd: serverDir,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_USER: ADMIN.user, ADMIN_PASSWORD: ADMIN.pass, DISABLE_SSDP: "true" },
    stdio: process.env.TEST_VERBOSE ? "inherit" : "ignore",
  });
}
async function waitUp() {
  for (let i = 0; i < 240; i++) {
    try { const r = await fetch(BASE + "/api/health", { headers: auth }); if (r.status < 500) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("server did not start");
}

test.before(async () => {
  // First run creates the schema; then stop, seed old-style rows, start again so the startup scrub runs.
  start(); await waitUp(); proc.kill(); await new Promise((r) => setTimeout(r, 800));
  const db = seed();
  db.exec(`INSERT INTO media_sources (id,name,type,base_url,token,created_at) VALUES ('s1','Plex','plex','http://plex:32400','secret-plex-token',1)`);
  db.exec(`INSERT INTO media_items (id,source_id,external_id,title,duration_ms,stream_url,added_at) VALUES ('i1','s1','1','Movie',60000,'http://plex:32400/library/parts/1/file.mkv?X-Plex-Token=secret-plex-token',1)`);
  db.exec(`INSERT INTO media_items (id,source_id,external_id,title,duration_ms,stream_url,added_at) VALUES ('i2','s1','2','Show',60000,'http://jf:8096/Videos/2/stream?static=true&api_key=secret-plex-token&x=1',1)`);
  db.close();
  start(); await waitUp();
});
test.after(() => proc.kill());

test("tokens saved by older versions are removed from stream_url at startup", async () => {
  const exp = await api("GET", "/api/config/export?includeSecrets=true");
  assert.equal(exp.status, 200);
  const items = exp.json.tables.media_items;
  for (const it of items) assert.doesNotMatch(it.stream_url, /secret-plex-token|X-Plex-Token|api_key/);
  assert.equal(items.find((i) => i.id === "i2").stream_url, "http://jf:8096/Videos/2/stream?static=true&x=1");
  const cat = await api("GET", "/api/catalog");
  assert.doesNotMatch(cat.text, /secret-plex-token/);
});

test("basic auth accepts a password with colons and refuses a wrong one", async () => {
  assert.equal((await api("GET", "/api/health")).status, 200);
  const bad = { authorization: "Basic " + Buffer.from("admin:pa").toString("base64") };
  assert.equal((await api("GET", "/api/health", { headers: bad })).status, 401);
  assert.equal((await api("GET", "/api/health", { headers: {} })).status, 401);
});

test("other websites cannot read the dashboard API, but players can still read streams", async () => {
  const evil = { origin: "https://evil.example" };
  const allow = async (url, init = {}) => (await fetch(BASE + url, { ...init, headers: { ...auth, ...evil, ...init.headers } })).headers.get("access-control-allow-origin");
  for (const url of ["/api/config/export?includeSecrets=true", "/api/config/stream-token", "/api/profiles", "/api/media-sources", "/"]) {
    assert.equal(await allow(url), null, url);
  }
  const preflight = { method: "OPTIONS", headers: { "access-control-request-method": "POST", "access-control-request-headers": "content-type" } };
  assert.equal(await allow("/api/config/import", preflight), null);
  for (const url of ["/epg.xml", "/playlist.m3u", "/lineup.json", "/stream/none", "/hls/none/playlist.m3u8"]) assert.equal(await allow(url), "*", url);
});

test("10 wrong PINs lock that profile for the caller, also for the right PIN", async () => {
  const make = async (name) => (await api("POST", "/api/profiles", { body: { name, pin: "4821" } })).json.id;
  const id = await make("Parent");
  const other = await make("Other");
  const pin = (who, value) => api("POST", `/api/profiles/${who}/verify-pin`, { body: { pin: value } });
  for (let i = 0; i < 9; i++) assert.deepEqual((await pin(id, String(i))).json, { ok: false });
  assert.deepEqual((await pin(id, "4821")).json, { ok: true }, "a right PIN clears the count");
  for (let i = 0; i < 10; i++) assert.equal((await pin(id, String(i))).status, 200);
  const locked = await pin(id, "4821");
  assert.equal(locked.status, 429);
  assert.equal(locked.json.ok, false);
  assert.deepEqual((await pin(other, "4821")).json, { ok: true }, "another profile still opens");
});

test("import rejects unknown tables columns and bad shapes without changing anything", async () => {
  const before = (await api("GET", "/api/config/export?includeSecrets=true")).json.tables.media_items.length;
  const evil = await api("POST", "/api/config/import", { body: { tables: { media_items: [{ "id) VALUES ('x'); DROP TABLE channels; --": 1 }] } } });
  assert.equal(evil.status, 400);
  assert.equal((await api("POST", "/api/config/import", { body: { tables: { media_items: "nope" } } })).status, 400);
  assert.equal((await api("POST", "/api/config/import", { body: { tables: { media_items: [5] } } })).status, 400);
  const after = (await api("GET", "/api/config/export?includeSecrets=true")).json.tables.media_items.length;
  assert.equal(after, before);
  assert.ok((await api("GET", "/api/channels")).status === 200, "channels table still exists");
});

test("import makes a backup, keeps saved source tokens, and leaves tables missing from the file alone", async () => {
  await api("POST", "/api/channels", { body: { name: "Keep me", number: 5 } });
  const exp = (await api("GET", "/api/config/export")).json; // default export: tokens are null
  assert.equal(exp.tables.media_sources[0].token, null);
  const payload = { tables: { media_sources: exp.tables.media_sources, media_items: exp.tables.media_items } };
  const r = await api("POST", "/api/config/import", { body: payload });
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.backup, /^pre-import-.*\.db$/);
  assert.ok(fs.existsSync(path.join(dataDir, "backups", r.json.backup)));
  const full = (await api("GET", "/api/config/export?includeSecrets=true")).json;
  assert.ok(full.tables.media_sources[0].token, "saved token survived a token-less import");
  assert.equal(full.tables.media_items.length, 2);
});

test("importing an export from 1.0.0 does not put the token back into stream_url", async () => {
  const full = (await api("GET", "/api/config/export?includeSecrets=true")).json;
  const items = full.tables.media_items.map((i) => ({ ...i, stream_url: i.stream_url + (i.stream_url.includes("?") ? "&" : "?") + "X-Plex-Token=secret-plex-token" }));
  const r = await api("POST", "/api/config/import", { body: { tables: { media_items: items } } });
  assert.equal(r.status, 200, r.text);
  const after = (await api("GET", "/api/config/export?includeSecrets=true")).json.tables.media_items;
  for (const it of after) assert.doesNotMatch(it.stream_url, /secret-plex-token|X-Plex-Token/);
});

// Last: it locks this address out of the dashboard for 15 minutes.
test("10 different wrong passwords block the dashboard login; repeating one does not", async () => {
  const basic = (user, pass) => ({ headers: { authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64") } });
  // An open page keeps sending the same old password after it was changed.
  for (let i = 0; i < 30; i++) assert.equal((await api("GET", "/api/health", basic("admin", "old-password"))).status, 401);
  assert.equal((await api("GET", "/api/health")).status, 200);
  // The tests above already used up a try or two, so the block comes a little before the tenth guess.
  for (let i = 0; i < 10; i++) assert.notEqual((await api("GET", "/api/health", basic("admin", `guess-${i}`))).status, 200);
  assert.equal((await api("GET", "/api/health")).status, 429, "blocked, also with the right password");
  assert.equal((await fetch(BASE + "/epg.xml")).status, 200, "players are not affected");
});
