// A rescan removes what has left the library, and only that.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { dataDir, db, load } from "./streamHelpers.mjs";

const { scanSource } = await load("lib/scan.ts");
let answers = {}; // path -> JSON, or a status number
const server = http.createServer((req, res) => {
  const answer = answers[req.url.split("?")[0]] ?? 404;
  res.statusCode = typeof answer === "number" ? answer : 200;
  res.end(JSON.stringify(typeof answer === "number" ? { MediaContainer: {} } : answer));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
test.after(() => server.close());

let n = 0;
function source(type, extra = {}) {
  const s = { id: `s${++n}`, name: "S", type, base_url: `http://127.0.0.1:${server.address().port}`, token: "t", root_path: null, ...extra };
  db.prepare("INSERT INTO media_sources (id, name, type, base_url, token, root_path, created_at) VALUES (?, ?, ?, ?, ?, ?, 0)").run(s.id, s.name, s.type, s.base_url, s.token, s.root_path);
  return s;
}
const saved = (s) => db.prepare("SELECT external_id FROM media_items WHERE source_id = ? ORDER BY external_id").all(s.id).map((r) => r.external_id);
const addItem = (s, externalId) => db.prepare("INSERT INTO media_items (id, source_id, external_id, title, duration_ms, stream_url, added_at) VALUES (?, ?, ?, 'T', 1000, 'x', 0)").run(`${s.id}-${externalId}`, s.id, externalId);
const jelly = (...ids) => ({ "/Items": { Items: ids.map((Id) => ({ Id, Name: Id, Type: "Movie", RunTimeTicks: 6e8 })) } });
const plexItems = (...ids) => ({ MediaContainer: { Metadata: ids.map((ratingKey) => ({ ratingKey, title: ratingKey, duration: 60000, Media: [{ Part: [{ key: "/p" }] }] })) } });

test("an item that left the library leaves its channel; the others and their marks stay", async () => {
  const s = source("jellyfin");
  const other = source("jellyfin");
  addItem(other, "b");
  answers = jelly("a", "b", "c");
  assert.equal(await scanSource(s), 3);
  const id = (x) => db.prepare("SELECT id FROM media_items WHERE source_id = ? AND external_id = ?").get(s.id, x).id;
  const keep = id("a");
  db.prepare("UPDATE media_items SET item_type = 'bumper' WHERE id = ?").run(keep);
  db.prepare("INSERT INTO channels (id, number, name, epoch_ms, created_at) VALUES ('c', 900, 'C', 0, 0)").run();
  for (const x of ["a", "b"]) db.prepare("INSERT INTO channel_items (id, channel_id, media_item_id, position) VALUES (?, 'c', ?, 0)").run(`ci-${x}`, id(x));

  answers = jelly("a", "c");
  assert.equal(await scanSource(s), 2);
  assert.deepEqual(saved(s), ["a", "c"]);
  assert.equal(id("a"), keep);
  assert.equal(db.prepare("SELECT item_type FROM media_items WHERE id = ?").get(keep).item_type, "bumper");
  assert.deepEqual(db.prepare("SELECT id FROM channel_items WHERE channel_id = 'c'").all().map((r) => r.id), ["ci-a"]);
  assert.deepEqual(saved(other), ["b"], "another source is not touched");
});

test("an empty or failed scan removes nothing", async () => {
  const s = source("jellyfin");
  answers = jelly("a");
  await scanSource(s);
  answers = jelly();
  assert.equal(await scanSource(s), 0);
  answers = { "/Items": 500 };
  await assert.rejects(scanSource(s), /500/);
  assert.deepEqual(saved(s), ["a"]);
});

test("one Plex library that does not answer stops the scan before anything is removed", async () => {
  const s = source("plex");
  const sections = { MediaContainer: { Directory: [{ key: "1", title: "Films", type: "movie" }, { key: "2", title: "Shows", type: "show" }] } };
  answers = { "/library/sections": sections, "/library/sections/1/all": plexItems("m1"), "/library/sections/2/all": plexItems("e1", "e2") };
  assert.equal(await scanSource(s), 3);
  answers["/library/sections/2/all"] = 500;
  await assert.rejects(scanSource(s), /500/);
  assert.deepEqual(saved(s), ["e1", "e2", "m1"]);
  answers["/library/sections/2/all"] = plexItems("e2");
  await scanSource(s);
  assert.deepEqual(saved(s), ["e2", "m1"]);
});

test("a local file that cannot be read for the moment stays; a deleted one goes", async () => {
  const dir = path.join(dataDir, "library");
  fs.mkdirSync(dir);
  const there = path.join(dir, "there.mkv");
  fs.writeFileSync(there, "not a video");
  const s = source("local", { root_path: dir });
  addItem(s, there);
  addItem(s, path.join(dir, "deleted.mkv"));
  assert.equal(await scanSource(s), 0);
  assert.deepEqual(saved(s), [there]);
});
