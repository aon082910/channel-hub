// Who may use the player routes: the home network as before, anyone else only with the stream token or the dashboard login.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const local = path.join(serverDir, "node_modules", "tsx", "dist", "cli.mjs");
const tsx = fs.existsSync(local) ? local : path.join(serverDir, "..", "node_modules", "tsx", "dist", "cli.mjs");
const PUBLIC = "203.0.113.9";
const login = (pass) => ({ authorization: "Basic " + Buffer.from(`admin:${pass}`).toString("base64") });
const procs = [];
let nextPort = 19100 + Math.floor(Math.random() * 300);

async function start(env) {
  const port = nextPort++;
  const proc = spawn(process.execPath, [tsx, "src/index.ts"], {
    cwd: serverDir,
    env: { ...process.env, STREAM_TOKEN: "", HOME_NETWORKS: "", PORT: String(port), DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "channelhub-")), ADMIN_USER: "admin", ADMIN_PASSWORD: "right-one", DISABLE_SSDP: "true", ...env },
    stdio: process.env.TEST_VERBOSE ? "inherit" : "ignore",
  });
  procs.push(proc);
  const base = `http://127.0.0.1:${port}`;
  const get = async (url, headers = {}) => { const r = await fetch(base + url, { headers }); return { status: r.status, text: await r.text() }; };
  for (let i = 0; i < 240; i++) {
    try { await get("/epg.xml"); break; } catch { await new Promise((r) => setTimeout(r, 250)); }
  }
  await fetch(base + "/api/channels", { method: "POST", headers: { ...login("right-one"), "content-type": "application/json" }, body: JSON.stringify({ name: "One", number: 1 }) });
  return get;
}
test.after(() => procs.forEach((p) => p.kill()));

const MEDIA = ["/stream/none", "/hls/none/playlist.m3u8", "/hls/none/seg.ts"];
const LISTS = ["/playlist.m3u", "/lineup.json"];

test("without a stream token: home as before, outside needs the dashboard login", async () => {
  const get = await start({});
  for (const url of MEDIA) assert.equal((await get(url)).status, 404, `home ${url}`);
  for (const url of LISTS) assert.equal((await get(url)).status, 200, `home ${url}`);
  // A proxy at home that names a home device is home too.
  for (const ip of ["192.168.1.50", "10.0.0.4, 172.18.0.1", "::ffff:192.168.1.9", "fd00::5", "100.101.102.103", "192.168.1.7:51000"]) {
    assert.equal((await get("/lineup.json", { "x-forwarded-for": ip })).status, 200, ip);
  }
  const outside = [
    { "x-forwarded-for": PUBLIC },
    { "x-forwarded-for": `192.168.1.50, ${PUBLIC}` }, // the visitor made up the first entry, the proxy added the second
    { "x-forwarded-for": `${PUBLIC}, 172.18.0.1` },
    { "x-forwarded-for": "2001:db8::1" },
    { "x-forwarded-for": "unknown" },
    { "x-real-ip": PUBLIC },
    { "cf-connecting-ip": PUBLIC },
    { forwarded: `for=${PUBLIC}` },
  ];
  for (const h of outside) for (const url of [...MEDIA, ...LISTS]) assert.equal((await get(url, h)).status, 401, `${JSON.stringify(h)} ${url}`);
  const far = { "x-forwarded-for": PUBLIC };
  assert.equal((await get("/stream/none?token=", far)).status, 401, "an empty token never matches an unset one");
  assert.equal((await get("/hls/none/playlist.m3u8", { ...far, ...login("right-one") })).status, 404, "the Watch page works after the dashboard login");
  // Guessing the dashboard password here counts like guessing it on the dashboard.
  for (let i = 0; i < 10; i++) assert.equal((await get("/stream/none", { ...far, ...login(`guess-${i}`) })).status, 401);
  assert.equal((await get("/stream/none", { ...far, ...login("right-one") })).status, 401, "blocked after 10 wrong passwords");
});

test("with a stream token: outside needs it everywhere, and the lists no longer hand it out", async () => {
  const get = await start({ STREAM_TOKEN: "s3cret" });
  const far = { "x-forwarded-for": PUBLIC };
  for (const url of LISTS) {
    const no = await get(url, far);
    assert.equal(no.status, 401, url);
    assert.doesNotMatch(no.text, /s3cret/);
    assert.equal((await get(`${url}?token=wrong`, far)).status, 401, url);
    const yes = await get(`${url}?token=s3cret`, far);
    assert.equal(yes.status, 200, url);
    assert.match(yes.text, /token=s3cret/);
    assert.match((await get(url)).text, /token=s3cret/, "home players still get complete links");
  }
  for (const url of MEDIA) {
    assert.equal((await get(url, far)).status, 401, url);
    assert.equal((await get(`${url}?token=s3cret`, far)).status, 404, url);
    assert.equal((await get(url)).status, 401, "the token stays required at home when it is set");
  }
});

test("HOME_NETWORKS adds addresses that count as home", async () => {
  const get = await start({ HOME_NETWORKS: "203.0.113.0/24, 2001:db8:1::/48, nonsense" });
  assert.equal((await get("/lineup.json", { "x-forwarded-for": PUBLIC })).status, 200);
  assert.equal((await get("/lineup.json", { "x-forwarded-for": "2001:db8:1::7" })).status, 200);
  assert.equal((await get("/lineup.json", { "x-forwarded-for": "198.51.100.1" })).status, 401);
});
