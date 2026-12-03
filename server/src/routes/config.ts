import { Router } from "express";
import fs from "node:fs";
import path from "node:path";
import { db, withTransaction } from "../db.js";
import { STREAM_TOKEN } from "../lib/auth.js";
import { stripToken } from "../lib/streamUrl.js";

export const configRouter = Router();

// Exposed only to authenticated dashboard sessions (this router sits behind dashboardAuth in
// index.ts) so the in-app Watch page can embed STREAM_TOKEN into its own HLS requests.
configRouter.get("/stream-token", (_req, res) => {
  res.json({ token: STREAM_TOKEN });
});

// Parents first (insert order). Delete order is the reverse.
const TABLES = [
  "media_sources", "media_items", "channels", "channel_items", "channel_dayparts", "daypart_items",
  "profiles", "recordings",
] as const;

configRouter.get("/export", (req, res) => {
  const includeSecrets = req.query.includeSecrets === "true";
  const dump: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    let rows = db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
    if (table === "media_sources" && !includeSecrets) {
      rows = rows.map((r) => ({ ...r, token: null }));
    }
    dump[table] = rows;
  }
  res.setHeader("Content-Disposition", 'attachment; filename="channel-hub-config.json"');
  res.json({ exportedAt: Date.now(), version: 1, tables: dump });
});

/** The real column names of a table, read from the database. Import only ever uses these, never names from the file. */
function columnsOf(table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

/** Copy of the database taken just before an import replaces it, so a bad file can be undone. */
function backupBeforeImport(): string {
  const dir = path.join(process.env.DATA_DIR ?? path.join(process.cwd(), "data"), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `pre-import-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  // Keep the newest 5.
  const old = fs.readdirSync(dir).filter((f) => f.startsWith("pre-import-")).sort().slice(0, -5);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}

configRouter.post("/import", (req, res) => {
  const { tables } = req.body ?? {};
  if (!tables || typeof tables !== "object" || Array.isArray(tables)) {
    return res.status(400).json({ error: "malformed import payload" });
  }

  // Validate everything before touching the data: only known tables, only real columns, rows must be objects.
  const plan: { table: (typeof TABLES)[number]; columns: string[]; rows: Record<string, unknown>[] }[] = [];
  for (const table of TABLES) {
    const rows = tables[table];
    if (rows === undefined) continue; // a table missing from the file is left alone
    if (!Array.isArray(rows)) return res.status(400).json({ error: `${table} must be a list` });
    const allowed = columnsOf(table);
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return res.status(400).json({ error: `${table} has a row that is not an object` });
      for (const key of Object.keys(row)) {
        if (!allowed.has(key)) return res.status(400).json({ error: `${table} has an unknown column "${key}"` });
      }
    }
    const columns = rows.length ? [...new Set(rows.flatMap((r: object) => Object.keys(r)))] : [];
    plan.push({ table, columns, rows });
  }

  try {
    // Source tokens are not in a default export (token: null). Keep the ones already saved for the same source id.
    const keptTokens = new Map(
      (db.prepare("SELECT id, token FROM media_sources WHERE token IS NOT NULL").all() as { id: string; token: string }[]).map((r) => [r.id, r.token])
    );
    const backup = backupBeforeImport();

    withTransaction(() => {
      // Only the tables present in the file are replaced, children first for the foreign keys.
      for (const { table } of [...plan].reverse()) db.exec(`DELETE FROM ${table}`);
      for (const { table, columns, rows } of plan) {
        if (!rows.length) continue;
        const stmt = db.prepare(`INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map((c) => `@${c}`).join(",")})`);
        for (const row of rows) {
          const values: Record<string, unknown> = {};
          for (const c of columns) values[c] = row[c] ?? null;
          if (table === "media_sources" && !values.token && typeof values.id === "string" && keptTokens.has(values.id)) {
            values.token = keptTokens.get(values.id);
          }
          // Exports made by 1.0.0 carry the source token inside stream_url. Never store it there again.
          if (table === "media_items" && typeof values.stream_url === "string") values.stream_url = stripToken(values.stream_url);
          stmt.run(values as Record<string, string | number | null>);
        }
      }
    });
    res.json({ imported: true, backup: path.basename(backup) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
