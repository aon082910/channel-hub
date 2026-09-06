import { Router } from "express";
import { db } from "../db.js";

export const catalogRouter = Router();

catalogRouter.get("/", (req, res) => {
  const q = String(req.query.q ?? "").trim();
  const sourceId = req.query.sourceId ? String(req.query.sourceId) : null;
  const itemType = req.query.itemType ? String(req.query.itemType) : null;
  const limit = Math.min(Number(req.query.limit ?? 100), 500);
  const offset = Number(req.query.offset ?? 0);

  const clauses: string[] = [];
  const whereParams: Record<string, string | number> = {};

  if (q) {
    clauses.push("(mi.title LIKE @q OR mi.series_title LIKE @q OR mi.genres LIKE @q)");
    whereParams.q = `%${q}%`;
  }
  if (sourceId) {
    clauses.push("mi.source_id = @sourceId");
    whereParams.sourceId = sourceId;
  }
  if (itemType) {
    clauses.push("mi.item_type = @itemType");
    whereParams.itemType = itemType;
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const items = db
    .prepare(
      `SELECT mi.*, ms.name AS source_name FROM media_items mi
       JOIN media_sources ms ON ms.id = mi.source_id
       ${where}
       ORDER BY mi.title ASC
       LIMIT @limit OFFSET @offset`
    )
    .all({ ...whereParams, limit, offset });

  const total = db
    .prepare(`SELECT COUNT(*) AS count FROM media_items mi ${where}`)
    .get(whereParams) as { count: number };

  res.json({ items, total: total.count });
});
