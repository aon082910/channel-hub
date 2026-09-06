import { Router } from "express";
import { db, withTransaction } from "../db.js";
import { STREAM_TOKEN } from "../lib/auth.js";

export const configRouter = Router();

// Exposed only to authenticated dashboard sessions (this router sits behind dashboardAuth in
// index.ts) so the in-app Watch page can embed STREAM_TOKEN into its own HLS requests.
configRouter.get("/stream-token", (_req, res) => {
  res.json({ token: STREAM_TOKEN });
});

const TABLES = ["media_sources", "media_items", "channels", "channel_items", "channel_dayparts", "daypart_items"] as const;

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

configRouter.post("/import", (req, res) => {
  const { tables } = req.body ?? {};
  if (!tables || typeof tables !== "object") return res.status(400).json({ error: "malformed import payload" });

  try {
    withTransaction(() => {
      // Children first to satisfy FK constraints on delete, parents first on insert.
      for (const table of [...TABLES].reverse()) db.exec(`DELETE FROM ${table}`);

      for (const table of TABLES) {
        const rows = (tables[table] as Record<string, unknown>[] | undefined) ?? [];
        if (!rows.length) continue;
        const columns = Object.keys(rows[0]);
        const stmt = db.prepare(
          `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map((c) => `@${c}`).join(",")})`
        );
        for (const row of rows) stmt.run(row as Record<string, string | number | null>);
      }
    });
    res.json({ imported: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
