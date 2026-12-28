// `docker stop` sends SIGTERM. Node as process 1 ignores it without a handler, so Docker waited and then killed
// the server. A stand-in ffmpeg (a small script on PATH) shows that a running recording is ended properly.
// Windows has no SIGTERM, so these tests run on Linux (CI and the container) only.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const skip = process.platform === "win32";
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// `node --import tsx`: the signal goes to the server itself, not to the tsx command around it.
async function start(ffmpeg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "channelhub-stop-"));
  // The health page asks for "ffmpeg -version" and waits for the answer.
  fs.writeFileSync(path.join(dir, "ffmpeg"), `#!/bin/sh\n[ "$1" = "-version" ] && exit 0\n${ffmpeg}`, { mode: 0o755 });
  const port = 20700 + Math.floor(Math.random() * 280);
  const proc = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: serverDir,
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PORT: String(port), DATA_DIR: dir, ADMIN_USER: "", ADMIN_PASSWORD: "", STREAM_TOKEN: "", DISABLE_SSDP: "true" },
    stdio: "ignore",
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 240; i++) {
    try { if ((await fetch(base + "/api/health")).status < 500) return { dir, proc, base }; } catch { /* not up */ }
    await sleep(100);
  }
  proc.kill("SIGKILL");
  throw new Error("server did not start");
}

async function stop({ proc }) {
  const t0 = Date.now();
  const ended = new Promise((r) => proc.once("exit", (code, sig) => r({ code, sig })));
  proc.kill("SIGTERM");
  const end = await Promise.race([ended, sleep(15000).then(() => ({ code: "still running" }))]);
  if (end.code === "still running") proc.kill("SIGKILL");
  return { ...end, ms: Date.now() - t0 };
}

async function record(base) {
  const post = (url, body) => fetch(base + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const channel = await post("/api/channels", { number: 5, name: "News" });
  const recording = await post(`/api/recordings/channels/${channel.id}`, { durationMinutes: 5 });
  await sleep(700);
  return recording;
}

test("SIGTERM closes the database and ends the server with code 0", { skip }, async () => {
  const s = await start("");
  const end = await stop(s);
  assert.deepEqual([end.code, end.sig], [0, null]);
  assert.ok(end.ms < 3000, `took ${end.ms} ms`);
  assert.equal(fs.existsSync(path.join(s.dir, "channelhub.db-wal")), false, "the database was not closed");
});

// Exit code 255 is what the real ffmpeg gives when SIGINT ends it.
test("SIGTERM lets a running recording finish its file and saves its end", { skip }, async () => {
  const s = await start('for f; do :; done\ntrap \'sleep 0.5; echo finished > "$f"; exit 255\' INT\nwhile :; do sleep 0.1; done\n');
  const rec = await record(s.base);
  const end = await stop(s);
  assert.deepEqual([end.code, end.sig], [0, null]);
  assert.equal(fs.readFileSync(rec.file_path, "utf8"), "finished\n");
  const db = new DatabaseSync(path.join(s.dir, "channelhub.db"));
  const row = db.prepare("SELECT status, completed_at FROM recordings WHERE id = ?").get(rec.id);
  db.close();
  assert.equal(row.status, "complete");
  assert.ok(row.completed_at > 0);
});

test("an ffmpeg that does not react does not hold up the stop", { skip }, async () => {
  const s = await start("trap '' INT\nwhile :; do sleep 0.1; done\n");
  await record(s.base);
  const end = await stop(s);
  assert.deepEqual([end.code, end.sig], [0, null]);
  assert.ok(end.ms < 9000, `took ${end.ms} ms`);
});
