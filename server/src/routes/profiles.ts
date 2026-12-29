import { Router } from "express";
import { v4 as uuid } from "uuid";
import { db } from "../db.js";
import { Limiter } from "../lib/limiter.js";
import { hashPin, verifyPin } from "../lib/pin.js";
import type { Profile } from "../types.js";

export const profilesRouter = Router();
const pinTries = new Limiter();

function redact(profile: Record<string, unknown>) {
  const { pin_hash, ...rest } = profile;
  return { ...rest, hasPin: !!pin_hash };
}

profilesRouter.get("/", (_req, res) => {
  const profiles = db.prepare("SELECT * FROM profiles ORDER BY created_at ASC").all() as Record<string, unknown>[];
  res.json(profiles.map(redact));
});

profilesRouter.post("/", (req, res) => {
  const { name, pin, allowed_channel_ids } = req.body ?? {};
  if (!name) return res.status(400).json({ error: "name is required" });

  const profile: Profile = {
    id: uuid(),
    name,
    pin_hash: pin ? hashPin(String(pin)) : null,
    allowed_channel_ids: Array.isArray(allowed_channel_ids) ? JSON.stringify(allowed_channel_ids) : null,
    created_at: Date.now(),
  };
  db.prepare(
    `INSERT INTO profiles (id, name, pin_hash, allowed_channel_ids, created_at)
     VALUES (@id, @name, @pin_hash, @allowed_channel_ids, @created_at)`
  ).run(profile as unknown as Record<string, string | number | null>);
  res.status(201).json(redact(profile as unknown as Record<string, unknown>));
});

profilesRouter.delete("/:id", (req, res) => {
  db.prepare("DELETE FROM profiles WHERE id = ?").run(req.params.id);
  res.status(204).end();
});

profilesRouter.post("/:id/verify-pin", (req, res) => {
  const profile = db.prepare("SELECT * FROM profiles WHERE id = ?").get(req.params.id) as unknown as Profile | undefined;
  if (!profile) return res.status(404).json({ ok: false });
  if (!profile.pin_hash) return res.json({ ok: true });
  const key = `${req.ip}|${profile.id}`;
  if (pinTries.blocked(key)) return res.status(429).json({ ok: false, error: "Too many wrong PINs. Try again in 15 minutes." });
  const ok = verifyPin(String(req.body?.pin ?? ""), profile.pin_hash);
  if (ok) pinTries.success(key);
  else pinTries.fail(key);
  res.json({ ok });
});
