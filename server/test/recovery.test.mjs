// What a crash leaves behind is put right at the next start.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir, db, sleep } from "./streamHelpers.mjs";

test("a recording cut off by a crash is marked failed at the next start; finished ones stay", async (t) => {
  db.prepare("INSERT INTO channels (id, number, name, epoch_ms, created_at) VALUES ('c', 1, 'C', 0, 0)").run();
  const add = db.prepare("INSERT INTO recordings (id, channel_id, title, file_path, status, started_at, duration_ms, completed_at) VALUES (?, 'c', 'T', 'x.ts', ?, 1, 1, ?)");
  add.run("cut", "recording", null);
  add.run("done", "complete", 5);
  const port = 21100 + Math.floor(Math.random() * 280);
  const server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ADMIN_USER: "", ADMIN_PASSWORD: "", DISABLE_SSDP: "true" },
    stdio: "ignore",
  });
  t.after(() => server.kill());
  let list;
  for (let i = 0; i < 240 && !list; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${port}/api/recordings`)).json(); } catch { await sleep(100); }
  }
  const rows = Object.fromEntries(list.map((r) => [r.id, r]));
  assert.equal(rows.cut.status, "failed");
  assert.ok(rows.cut.completed_at > 1);
  assert.deepEqual([rows.done.status, rows.done.completed_at], ["complete", 5]);
});
