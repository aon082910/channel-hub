// How a channel is streamed: at normal speed, without piling up in memory, and without leaving ffmpeg behind.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { channelPlaying, dataDir, db, fakeFfmpeg, hasFfmpeg, load, makeClip, realFfmpeg, sleep, until, viewer } from "./streamHelpers.mjs";

const { streamChannel } = await load("lib/itemFeed.ts");
const hls = await load("lib/hls.ts");
const { buildReturningSoonArgs } = await load("lib/filler.ts");
test.afterEach(() => { hls.stopAllHls(); realFfmpeg(); });

const FAST = "const b=Buffer.alloc(65536);const w=()=>{while(process.stdout.write(b));process.stdout.once('drain',w)};w()";
const FOREVER = "setInterval(()=>{},1000)";
const isMuxer = (args) => args.includes("pipe:0");
const alive = ({ proc }) => proc.exitCode === null && proc.signalCode === null;

test("a viewer who reads slowly does not fill the server's memory", async () => {
  const starts = fakeFfmpeg(() => FAST);
  const res = viewer({ reads: false });
  streamChannel(channelPlaying("x.mp4"), res);
  await until(() => res.writableLength > 0);
  await sleep(700);
  assert.ok(res.writableLength > 0 && res.writableLength < 1e6, `${res.writableLength} bytes are waiting`);
  res.destroy();
  assert.ok(await until(() => !alive(starts[0])), "ffmpeg ends with the viewer");
});

test("ffmpeg reads every input at normal speed", async () => {
  const starts = fakeFfmpeg(() => FOREVER);
  const res = viewer();
  streamChannel(channelPlaying("x.mp4"), res);
  for (const args of [starts[0].args, buildReturningSoonArgs("Next", 60, 0)]) {
    const inputs = args.flatMap((a, i) => (a === "-i" ? [i] : []));
    let from = 0;
    for (const i of inputs) { assert.ok(args.slice(from, i).includes("-re"), args.join(" ")); from = i; }
  }
  res.destroy();
});

test("when the HLS muxer dies, the item's ffmpeg is ended too", async () => {
  const starts = fakeFfmpeg((args) => (isMuxer(args) ? "setTimeout(()=>{},300)" : FOREVER));
  hls.buildHls(channelPlaying("x.mp4")).catch(() => {});
  await until(() => starts.length === 2);
  const item = starts.find((s) => !isMuxer(s.args));
  assert.ok(await until(() => !alive(item)), "the item's ffmpeg still runs");
});

for (const [what, script] of [["dies while video is written to it", "setTimeout(()=>process.exit(1),200)"], ["does not start", "missing"]]) {
  test(`an HLS muxer that ${what} does not stop the server`, async () => {
    fakeFfmpeg((args) => (isMuxer(args) ? script : FAST));
    const errors = [];
    const onError = (err) => errors.push(err.code);
    process.on("uncaughtException", onError);
    await assert.rejects(hls.buildHls(channelPlaying("x.mp4")), /HLS/);
    await sleep(300);
    process.off("uncaughtException", onError);
    assert.deepEqual(errors, []);
    assert.deepEqual(hls.activeHlsChannelIds(), []);
  });
}

const isFiller = (args) => args.includes("lavfi");

for (const [what, script] of [["an item that cannot be played", "process.exit(1)"], ["an ffmpeg that is not there", "missing"]]) {
  test(`${what} is tried again slowly, then replaced`, async () => {
    const starts = fakeFfmpeg((args) => (isFiller(args) && script !== "missing" ? FOREVER : script));
    const res = viewer();
    streamChannel(channelPlaying("gone.mp4"), res);
    await sleep(5000);
    res.destroy();
    assert.equal(starts.filter((s) => !isFiller(s.args)).length, 3, `${starts.length} starts in 5 s`);
    assert.equal(starts.filter((s) => isFiller(s.args)).length, 1);
    assert.equal(starts.at(-1).args.at(starts.at(-1).args.indexOf("-t") + 1) <= 60, true, "the item is tried again after a minute");
    await sleep(500);
    assert.equal(starts.length, 4, "nothing starts after the viewer has left");
  });
}

test("breaks with a good minute between them do not add up", async () => {
  const realNow = Date.now;
  let later = 0;
  // Started at one moment, ended a minute later: the clock moves on while each ffmpeg starts.
  const starts = fakeFfmpeg(() => { later += 61000; return "setTimeout(()=>process.exit(1),50)"; });
  const channel = channelPlaying("breaks.mp4");
  db.prepare("UPDATE media_items SET duration_ms = 86400000 WHERE stream_url = 'breaks.mp4'").run();
  const res = viewer();
  try {
    Date.now = () => realNow() + later;
    streamChannel(channel, res);
    for (let i = 0; i < 80 && starts.length < 4; i++) await sleep(100);
  } finally {
    res.destroy();
    Date.now = realNow;
  }
  assert.equal(starts.length >= 4, true);
  assert.equal(starts.some((s) => isFiller(s.args)), false);
});

test("the returning-soon picture plays for a channel whose file is missing", { skip: !hasFfmpeg }, async () => {
  const res = viewer();
  streamChannel(channelPlaying(path.join(dataDir, "missing.mp4")), res);
  assert.ok(await until(() => res.chunks.length > 5, 15000), "no picture");
  res.destroy();
});

test("a real channel arrives at the speed it is watched", { skip: !hasFfmpeg }, async () => {
  const res = viewer();
  streamChannel(channelPlaying(makeClip("pace.mp4")), res);
  await until(() => res.chunks.length > 0, 10000);
  await sleep(4000);
  res.destroy();
  const file = path.join(dataDir, "pace.ts");
  fs.writeFileSync(file, Buffer.concat(res.chunks));
  const seconds = Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).stdout);
  assert.ok(seconds > 1 && seconds < 8, `${seconds} s of video in 4 s`);
});

test("HLS starts in time, and its segments stay long enough to be watched", { skip: !hasFfmpeg }, async (t) => {
  const t0 = Date.now();
  const dir = await hls.buildHls(channelPlaying(makeClip("hls.mp4")));
  const ms = Date.now() - t0;
  assert.ok(ms < 15000, `the first playlist took ${ms} ms`);
  t.diagnostic(`first HLS playlist after ${ms} ms`);
  const first = fs.readFileSync(path.join(dir, "playlist.m3u8"), "utf8").match(/^.+\.ts$/m)[0];
  await sleep(5000);
  assert.ok(fs.readFileSync(path.join(dir, "playlist.m3u8"), "utf8").includes(first), "the first segment is gone after 5 s");
});
