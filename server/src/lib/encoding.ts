// How every item is encoded, so that a channel is one even stream from item to item.

const WIDTH = 1920;
const HEIGHT = 1080;

// Many players stop or show a broken picture when the format changes from one item to the next, so everything gets
// the same size (black bars, never stretched: "dar" is the shape the picture should have), frame rate and pixels.
export const PICTURE_FILTER = [
  `scale=w=trunc(min(${WIDTH}\\,${HEIGHT}*dar)/2)*2:h=trunc(min(${HEIGHT}\\,${WIDTH}/dar)/2)*2`,
  `pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2`,
  "setsar=1",
  "fps=30000/1001",
  "format=yuv420p",
].join(",");

export const AUDIO_ARGS = ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2"];

export function videoCodecArgs(): string[] {
  switch (process.env.HW_ENCODER) { // "nvenc" | "vaapi" | "qsv" | "videotoolbox" | undefined for software
    case "nvenc":
      return ["-vf", PICTURE_FILTER, "-c:v", "h264_nvenc", "-preset", "p4"];
    case "vaapi":
      // h264_vaapi takes only pictures that are already on the graphics card.
      return ["-vaapi_device", "/dev/dri/renderD128", "-vf", `${PICTURE_FILTER},format=nv12,hwupload`, "-c:v", "h264_vaapi"];
    case "qsv":
      return ["-vf", PICTURE_FILTER, "-c:v", "h264_qsv"];
    case "videotoolbox":
      return ["-vf", PICTURE_FILTER, "-c:v", "h264_videotoolbox"];
    default:
      return ["-vf", PICTURE_FILTER, "-c:v", "libx264", "-preset", "veryfast"];
  }
}

// Players and the HLS muxer (which copies) can only start at a keyframe. ffmpeg's own default is one per 250
// frames, about 10 seconds of real time.
export const KEYFRAME_ARGS = ["-g", "60"];
