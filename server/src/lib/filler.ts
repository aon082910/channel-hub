// Builds ffmpeg args for a "<Next Show> returns in MM:SS" interstitial, rendered live —
// no pre-recorded clip needed. Mirrors the "Returning Soon" screen Plex Live TV shows between
// programs, but generated fresh per gap so the countdown and title are always accurate.

import { AUDIO_ARGS, KEYFRAME_ARGS, PICTURE_FILTER } from "./encoding.js";

function escapeDrawtext(text: string): string {
  // Order matters: backslash first, then the characters drawtext/filtergraph treat specially.
  // "%" has no working escape in drawtext's text= value (it's reserved for %{...} expansion,
  // and neither "\%" nor "%%" is accepted by this ffmpeg build) — simplest safe fix is to drop it.
  return text
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "’") // avoid unbalanced quotes inside the single-quoted text= value
    .replace(/:/g, "\\:")
    .replace(/%/g, "");
}

export function buildReturningSoonArgs(nextTitle: string, totalSec: number, offsetSec: number, lengthSec = totalSec - offsetSec): string[] {
  const remainAtStart = Math.max(0.1, totalSec - offsetSec);
  const clipDuration = Math.max(0.1, lengthSec).toFixed(2); // may end before the countdown does
  const safeTitle = escapeDrawtext(nextTitle || "Your program");
  const remainExpr = `max(0\\,(${remainAtStart.toFixed(2)}-t))`;
  const minutesExpr = `trunc(${remainExpr}/60)`;
  const secondsExpr = `trunc(mod(${remainExpr}\\,60))`;
  const countdownText = `%{eif\\:${minutesExpr}\\:d\\:2}\\:%{eif\\:${secondsExpr}\\:d\\:2}`;

  const filterComplex = [
    `[0:v]hue=h=t*25:s=1.1[bg]`,
    `[bg]drawtext=text='${safeTitle}':fontcolor=white:fontsize=48:x=(w-text_w)/2:y=(h/2)-70[t1]`,
    `[t1]drawtext=text='returns in':fontcolor=white@0.8:fontsize=28:x=(w-text_w)/2:y=(h/2)-10[t2]`,
    `[t2]drawtext=text='${countdownText}':fontcolor=white:fontsize=72:x=(w-text_w)/2:y=(h/2)+30[t3]`,
    `[t3]${PICTURE_FILTER}[v]`,
  ].join(";");

  return [
    "-hide_banner",
    "-loglevel", "error",
    "-re", "-f", "lavfi", "-i", `color=c=0x1a2340:s=1280x720:d=${clipDuration}`,
    "-re", "-f", "lavfi", "-i", `anullsrc=r=48000:cl=stereo`,
    "-filter_complex", filterComplex,
    "-map", "[v]",
    "-map", "1:a",
    "-t", clipDuration,
    "-c:v", "libx264", "-preset", "veryfast",
    ...KEYFRAME_ARGS,
    ...AUDIO_ARGS,
    "-f", "mpegts",
    "-mpegts_flags", "resend_headers",
    "pipe:1",
  ];
}
