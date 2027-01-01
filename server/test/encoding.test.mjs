// Every item is encoded in the same way, so that a channel is one even stream.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { channelPlaying, dataDir, fakeFfmpeg, hasFfmpeg, load, makeClip, realFfmpeg, until, viewer } from "./streamHelpers.mjs";

const { streamChannel } = await load("lib/itemFeed.ts");
test.afterEach(() => { delete process.env.HW_ENCODER; realFfmpeg(); });

function itemArgs() {
  const starts = fakeFfmpeg(() => "setInterval(()=>{},1000)");
  const res = viewer();
  streamChannel(channelPlaying("x.mp4"), res);
  res.destroy();
  return starts[0].args;
}
const filter = (args) => args[args.indexOf("-vf") + 1] ?? "";

test("VAAPI gets its pictures uploaded to the graphics card", () => {
  process.env.HW_ENCODER = "vaapi";
  const args = itemArgs();
  assert.equal(args.filter((a) => a === "-vf").length, 1, "a second -vf would replace the first");
  assert.match(filter(args), /(^|,)format=nv12,hwupload$/);
  delete process.env.HW_ENCODER;
  assert.doesNotMatch(filter(itemArgs()), /hwupload/);
});

// Two seconds of what a viewer gets, as a file.
async function watch(streamUrl, name) {
  const res = viewer();
  streamChannel(channelPlaying(streamUrl), res);
  await until(() => Buffer.concat(res.chunks).length > 60000, 12000);
  res.destroy();
  const file = path.join(dataDir, name);
  fs.writeFileSync(file, Buffer.concat(res.chunks));
  return file;
}
const FIELDS = "stream=codec_name,width,height,pix_fmt,sample_aspect_ratio,r_frame_rate,sample_rate,channels";
// Older versions of ffprobe print the streams twice, the first time with "program|" in front.
const format = (file) => [...new Set(String(spawnSync("ffprobe", ["-v", "error", "-show_entries", FIELDS, "-of", "compact", file]).stdout).match(/stream\|codec_name=\S+/g))].sort().reverse().join("\n");

test("items of every kind, and the returning-soon picture, come out in one format", { skip: !hasFfmpeg }, async () => {
  const clips = [
    makeClip("small.mp4"),
    makeClip("odd.mkv", { size: "718x404", rate: 50, audio: ["-ar", "48000", "-ac", "6"] }),
  ];
  const { buildReturningSoonArgs } = await load("lib/filler.ts");
  const soon = path.join(dataDir, "soon.ts");
  const made = spawnSync("ffmpeg", [...buildReturningSoonArgs("Next: 100% 'live'", 1, 0).slice(0, -1), soon]);
  assert.equal(made.status, 0, String(made.stderr));
  const formats = [...(await Promise.all(clips.map((c, i) => watch(c, `f${i}.ts`)))), soon].map(format);
  assert.match(formats[0], /width=1920\|height=1080.*yuv420p.*30000\/1001[^]*48000\|channels=2/);
  assert.equal(formats[1], formats[0]);
  assert.equal(formats[2], formats[0]);
});

test("a picture with oblong pixels keeps its shape", { skip: !hasFfmpeg }, async () => {
  // 320x240 with pixels twice as wide as high is 8:3: full width, bars of 180 lines above and below.
  const clip = path.join(dataDir, "wide.mkv");
  spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=white:s=320x240:d=120:r=25,setsar=2", "-c:v", "libx264", "-preset", "ultrafast", clip]);
  const res = viewer();
  streamChannel(channelPlaying(clip), res);
  await until(() => Buffer.concat(res.chunks).length > 8000, 12000);
  res.destroy();
  const { stdout } = spawnSync("ffmpeg", ["-v", "error", "-f", "mpegts", "-i", "pipe:0", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], { input: Buffer.concat(res.chunks), maxBuffer: 1e8 });
  const light = (x, y) => stdout[y * 1920 + x] > 128;
  assert.equal(stdout.length, 1920 * 1080);
  assert.deepEqual([light(960, 170), light(960, 190), light(5, 540), light(1915, 540), light(960, 890), light(960, 910)], [false, true, true, true, true, false]);
});
