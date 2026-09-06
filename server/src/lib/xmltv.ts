import type { Channel } from "../types.js";
import { upcomingItems } from "./scheduler.js";

function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function toXmltvTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())} +0000`
  );
}

export function generateXmltv(channels: Channel[], windowHours = 48): string {
  const lines: string[] = [`<?xml version="1.0" encoding="UTF-8"?>`, `<tv generator-info-name="Channel-Hub">`];

  for (const ch of channels) {
    lines.push(`  <channel id="channel-${ch.number}">`);
    lines.push(`    <display-name>${xmlEscape(ch.name)}</display-name>`);
    lines.push(`  </channel>`);
  }

  for (const ch of channels) {
    const items = upcomingItems(ch, windowHours * 3600000);
    for (const item of items) {
      const start = toXmltvTime(item.startMs);
      const stop = toXmltvTime(item.startMs + item.duration_ms);
      lines.push(`  <programme start="${start}" stop="${stop}" channel="channel-${ch.number}">`);
      lines.push(`    <title lang="en">${xmlEscape(item.title)}</title>`);
      if (item.summary) lines.push(`    <desc lang="en">${xmlEscape(item.summary)}</desc>`);
      if (item.genres) {
        for (const g of item.genres.split(",").filter(Boolean)) {
          lines.push(`    <category lang="en">${xmlEscape(g)}</category>`);
        }
      }
      lines.push(`  </programme>`);
    }
  }

  lines.push(`</tv>`);
  return lines.join("\n");
}
