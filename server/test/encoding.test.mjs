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
