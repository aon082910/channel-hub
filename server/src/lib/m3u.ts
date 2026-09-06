import type { Channel } from "../types.js";
import { withStreamToken } from "./auth.js";

export function generateM3u(channels: Channel[], publicBaseUrl: string): string {
  const lines = ["#EXTM3U"];
  for (const ch of channels.sort((a, b) => a.number - b.number)) {
    lines.push(
      `#EXTINF:-1 tvg-id="channel-${ch.number}" tvg-chno="${ch.number}" tvg-name="${ch.name}" group-title="Channel-Hub",${ch.name}`
    );
    lines.push(withStreamToken(`${publicBaseUrl.replace(/\/$/, "")}/stream/${ch.id}`));
  }
  return lines.join("\n");
}
