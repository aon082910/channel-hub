// How every item is encoded, so that a channel is one even stream from item to item.

export function videoCodecArgs(): string[] {
  switch (process.env.HW_ENCODER) { // "nvenc" | "vaapi" | "qsv" | "videotoolbox" | undefined for software
    case "nvenc":
      return ["-c:v", "h264_nvenc", "-preset", "p4"];
    case "vaapi":
      // h264_vaapi takes only pictures that are already on the graphics card.
      return ["-vaapi_device", "/dev/dri/renderD128", "-vf", "format=nv12,hwupload", "-c:v", "h264_vaapi"];
    case "qsv":
      return ["-c:v", "h264_qsv"];
    case "videotoolbox":
      return ["-c:v", "h264_videotoolbox"];
    default:
      return ["-c:v", "libx264", "-preset", "veryfast"];
  }
}

// Players and the HLS muxer (which copies) can only start at a keyframe. ffmpeg's own default is one per 250
// frames, about 10 seconds of real time.
export const KEYFRAME_ARGS = ["-g", "60"];
