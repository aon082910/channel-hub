import fetch from "node-fetch";

// Scoped deliberately to archive.org's public-domain vintage-commercial collections, not a
// generic "any free site" scraper — these collections (Prelinger Archive, Classic TV
// Commercials) are explicitly public domain / rights-cleared for reuse, which arbitrary ad
// sources are not.
const DEFAULT_COLLECTIONS = ["prelinger", "classic_tv_commercials"];

export interface ArchiveSearchResult {
  identifier: string;
  title: string;
  description: string | null;
}

export async function searchArchiveCommercials(query: string, limit = 20): Promise<ArchiveSearchResult[]> {
  const collectionClause = DEFAULT_COLLECTIONS.map((c) => `collection:(${c})`).join(" OR ");
  const q = `(${collectionClause}) AND mediatype:(movies) AND (${query || "commercial"})`;
  const url = new URL("https://archive.org/advancedsearch.php");
  url.searchParams.set("q", q);
  url.searchParams.set("fl[]", "identifier");
  url.searchParams.append("fl[]", "title");
  url.searchParams.append("fl[]", "description");
  url.searchParams.set("rows", String(limit));
  url.searchParams.set("output", "json");

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`archive.org search failed: ${res.status}`);
  const data = (await res.json()) as { response?: { docs?: any[] } };
  const docs = data.response?.docs ?? [];
  return docs.map((d) => ({
    identifier: d.identifier,
    title: Array.isArray(d.title) ? d.title[0] : d.title ?? d.identifier,
    description: Array.isArray(d.description) ? d.description[0] : d.description ?? null,
  }));
}

export interface ArchiveFile {
  identifier: string;
  title: string;
  downloadUrl: string;
}

const PLAYABLE_EXT = [".mp4", ".ogv", ".mpg", ".mpeg"];

export async function resolveArchiveItemFile(identifier: string, title: string): Promise<ArchiveFile | null> {
  const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
  if (!res.ok) throw new Error(`archive.org metadata failed: ${res.status}`);
  const data = (await res.json()) as { files?: { name: string; format?: string }[] };
  const files = data.files ?? [];
  const playable = files.find((f) => PLAYABLE_EXT.some((ext) => f.name.toLowerCase().endsWith(ext)));
  if (!playable) return null;
  return {
    identifier,
    title,
    downloadUrl: `https://archive.org/download/${identifier}/${encodeURIComponent(playable.name)}`,
  };
}
