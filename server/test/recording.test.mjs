// A recording whose ffmpeg cannot start must fail by itself, not take the whole server down.
import test from "node:test";
import assert from "node:assert/strict";
import { db, sleep } from "./streamHelpers.mjs";

const { startRecording } = await import("../src/lib/recording.ts");

test("a missing ffmpeg marks the recording failed and the server keeps running", async (t) => {
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH");
  const before = process.env[key];
  t.after(() => { process.env[key] = before; });
  db.prepare("INSERT INTO channels (id, number, name, epoch_ms, created_at) VALUES ('rec', 90, 'Rec', 0, 0)").run();
  process.env[key] = "";
  const rec = startRecording({ id: "rec", name: "Rec" }, 1);
  let row;
  for (let i = 0; i < 50; i++) {
    row = db.prepare("SELECT status, completed_at FROM recordings WHERE id = ?").get(rec.id);
    if (row.status !== "recording") break;
    await sleep(50);
  }
  assert.equal(row.status, "failed");
  assert.ok(row.completed_at > 0);
});
