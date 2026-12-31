// How every item is encoded, so that a channel is one even stream from item to item.

const HW_ENCODER = process.env.HW_ENCODER; // "nvenc" | "vaapi" | "qsv" | "videotoolbox" | undefined for software

export function videoCodecArgs(): string[] {
  switch (HW_ENCODER) {
    case "nvenc":
      return ["-c:v", "h264_nvenc", "-preset", "p4"];
    case "vaapi":
      return ["-vaapi_device", "/dev/dri/renderD128", "-c:v", "h264_vaapi"];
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
