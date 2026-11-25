import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/** Constant-time string compare, so a wrong password cannot be found out by timing. */
function safeEqual(a: string, b: string): boolean {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
}

const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
export const STREAM_TOKEN = process.env.STREAM_TOKEN ?? null;

/**
 * Protects the dashboard/API when ADMIN_USER + ADMIN_PASSWORD are set. Left as a no-op
 * otherwise, since a fresh install with nothing configured should still be usable.
 */
export function dashboardAuth(req: Request, res: Response, next: NextFunction): void {
  if (!ADMIN_USER || !ADMIN_PASSWORD) return next();

  const header = req.headers.authorization;
  if (header?.startsWith("Basic ")) {
    // Split on the FIRST colon only: a password may itself contain colons.
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const i = decoded.indexOf(":");
    const user = i < 0 ? decoded : decoded.slice(0, i);
    const pass = i < 0 ? "" : decoded.slice(i + 1);
    if (safeEqual(user, ADMIN_USER) && safeEqual(pass, ADMIN_PASSWORD)) return next();
  }

  res.setHeader("WWW-Authenticate", 'Basic realm="Channel-Hub"');
  res.status(401).end("Authentication required");
}

/**
 * Protects stream/HLS/guide endpoints with a shared-secret token when STREAM_TOKEN is set.
 * Skipped by default since most IPTV clients/HDHomeRun-style discovery can't prompt for auth;
 * generated M3U/lineup URLs automatically embed the token so configured clients "just work".
 */
export function streamAuth(req: Request, res: Response, next: NextFunction): void {
  if (!STREAM_TOKEN) return next();
  if (typeof req.query.token === "string" && safeEqual(req.query.token, STREAM_TOKEN)) return next();
  res.status(401).end("Missing or invalid stream token");
}

export function withStreamToken(url: string): string {
  if (!STREAM_TOKEN) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(STREAM_TOKEN)}`;
}

export const authEnabled = !!(ADMIN_USER && ADMIN_PASSWORD);
