// How a channel is streamed: at normal speed, without piling up in memory, and without leaving ffmpeg behind.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { channelPlaying, dataDir, fakeFfmpeg, hasFfmpeg, load, makeClip, realFfmpeg, sleep, until, viewer } from "./streamHelpers.mjs";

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
