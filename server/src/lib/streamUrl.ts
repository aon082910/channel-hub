import { db } from "../db.js";
import { decryptSecret } from "./crypto.js";

/**
 * Plex and Jellyfin/Emby stream URLs need the source's access token. The token is never stored in
 * media_items.stream_url (that column is returned by APIs and exports). It is added here, at the moment
 * ffmpeg is started, from the encrypted token on the source row.
 */
export function resolveStreamUrl(item: { source_id: string; stream_url: string }): string {
  const row = db.prepare("SELECT type, token FROM media_sources WHERE id = ?").get(item.source_id) as
    | { type: string; token: string | null }
    | undefined;
  if (!row?.token) return item.stream_url;
  const token = decryptSecret(row.token);
  if (!token) return item.stream_url;
  if (row.type !== "plex" && row.type !== "jellyfin" && row.type !== "emby") return item.stream_url;
  const base = stripToken(item.stream_url); // never send the token twice if an old row still holds one
  const sep = base.includes("?") ? "&" : "?";
  if (row.type === "plex") return `${base}${sep}X-Plex-Token=${encodeURIComponent(token)}`;
  return `${base}${sep}api_key=${encodeURIComponent(token)}`;
  return item.stream_url;
}

const TOKEN_PARAMS = /([?&])(X-Plex-Token|api_key)=[^&]*(&|$)/gi;

/** Remove a token query parameter from a URL string. */
export function stripToken(url: string): string {
  let out = url;
  let prev: string;
  do {
    prev = out;
    out = out.replace(TOKEN_PARAMS, (_m, lead: string, _k: string, tail: string) => (tail === "&" ? lead : ""));
  } while (out !== prev);
  return out.replace(/[?&]$/, "");
}

/** One-time clean-up of rows saved by older versions, which stored the token inside stream_url. */
export function scrubStoredTokens(): number {
  const rows = db
    .prepare("SELECT id, stream_url FROM media_items WHERE stream_url LIKE '%X-Plex-Token=%' OR stream_url LIKE '%api_key=%'")
    .all() as { id: string; stream_url: string }[];
  const update = db.prepare("UPDATE media_items SET stream_url = ? WHERE id = ?");
  for (const r of rows) update.run(stripToken(r.stream_url), r.id);
  if (rows.length) console.log(`Channel-Hub: removed saved access tokens from ${rows.length} stream URLs`);
  return rows.length;
}
