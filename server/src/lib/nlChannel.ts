import type { ChannelRule } from "../types.js";
import { RATING_SCALE } from "../types.js";

// A small, dependency-free heuristic parser — no external LLM/API key required. It looks for
// known genre words, decade/year mentions, and family-friendliness cues in free text and turns
// them into a ChannelRule. Good enough to save someone from hand-filling the rule form for
// common requests like "90s action movies" or "kid-friendly cartoons"; not real NLU.
const GENRE_KEYWORDS: Record<string, string> = {
  comedy: "Comedy", comedies: "Comedy",
  action: "Action",
  drama: "Drama", dramas: "Drama",
  horror: "Horror", scary: "Horror",
  "sci-fi": "Science Fiction", scifi: "Science Fiction", "science fiction": "Science Fiction",
  fantasy: "Fantasy",
  animation: "Animation", animated: "Animation", cartoon: "Animation", cartoons: "Animation",
  documentary: "Documentary", documentaries: "Documentary",
  thriller: "Thriller",
  romance: "Romance", romantic: "Romance",
  crime: "Crime",
  mystery: "Mystery",
  western: "Western", westerns: "Western",
  musical: "Music", musicals: "Music",
  war: "War",
  family: "Family",
};

const KID_FRIENDLY_WORDS = ["kid", "kids", "children", "family-friendly", "family friendly", "toddler"];

function findDecade(text: string): { yearFrom?: number; yearTo?: number } {
  const fullDecadeMatch = text.match(/\b(19|20)(\d0)s\b/i);
  if (fullDecadeMatch) {
    const startYear = Number(fullDecadeMatch[1] + fullDecadeMatch[2]);
    return { yearFrom: startYear, yearTo: startYear + 9 };
  }
  // Colloquial shorthand ("90s", "80s") with no century — infer one: small numbers (00-29) read
  // as the current century (20s -> 2020s), everything else as the 1900s (90s -> 1990s).
  const shortDecadeMatch = text.match(/\b(\d0)s\b/);
  if (shortDecadeMatch) {
    const twoDigit = Number(shortDecadeMatch[1]);
    const startYear = twoDigit <= 29 ? 2000 + twoDigit : 1900 + twoDigit;
    return { yearFrom: startYear, yearTo: startYear + 9 };
  }
  const rangeMatch = text.match(/\b(19|20)\d{2}\b.*\b(19|20)\d{2}\b/);
  if (rangeMatch) {
    const years = text.match(/\b(19|20)\d{2}\b/g)!.map(Number).sort((a, b) => a - b);
    return { yearFrom: years[0], yearTo: years[years.length - 1] };
  }
  const singleYear = text.match(/\bfrom (19|20)\d{2}\b/);
  if (singleYear) {
    const year = Number(singleYear[0].replace(/\D/g, ""));
    return { yearFrom: year, yearTo: year };
  }
  return {};
}

export function parseChannelDescription(description: string): { rule: ChannelRule; suggestedName: string } {
  const text = description.toLowerCase();
  const rule: ChannelRule = {};

  const genres = new Set<string>();
  for (const [keyword, genre] of Object.entries(GENRE_KEYWORDS)) {
    if (new RegExp(`\\b${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text)) genres.add(genre);
  }
  if (genres.size) rule.genres = [...genres];

  Object.assign(rule, findDecade(text));

  if (KID_FRIENDLY_WORDS.some((w) => text.includes(w))) {
    rule.maxRating = "PG";
  } else {
    // Word-boundary match only — a plain .includes() would match "R" inside "thriller".
    const ratingMatch = RATING_SCALE.find((r) => new RegExp(`\\b${r.toLowerCase()}\\b`).test(text));
    if (ratingMatch) rule.maxRating = ratingMatch;
  }

  const namePieces: string[] = [];
  if (rule.yearFrom && rule.yearTo && rule.yearTo - rule.yearFrom <= 10 && rule.yearFrom % 10 === 0) {
    namePieces.push(`${String(rule.yearFrom).slice(2)}s`);
  }
  if (genres.size) namePieces.push([...genres][0]);
  if (rule.maxRating === "PG" && KID_FRIENDLY_WORDS.some((w) => text.includes(w))) namePieces.unshift("Family");
  const suggestedName = namePieces.length ? namePieces.join(" ") + " Channel" : "New Channel";

  return { rule, suggestedName };
}
