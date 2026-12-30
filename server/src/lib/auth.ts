import crypto from "node:crypto";
import { isFromHome } from "./home.js";
import { Limiter } from "./limiter.js";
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

const logins = new Limiter();
/** The last wrong login per caller. An open page repeats an old password with every request; that is one try. */
const lastWrong = new Map<string, string>();

/** Checks the Basic login of a request against ADMIN_USER and ADMIN_PASSWORD; wrong ones count toward the limit. */
function checkLogin(req: Request): "ok" | "wrong" | "blocked" {
  const header = req.headers.authorization;
  if (!ADMIN_USER || !ADMIN_PASSWORD || !header?.startsWith("Basic ")) return "wrong";
  // Split on the FIRST colon only: a password may itself contain colons.
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const i = decoded.indexOf(":");
  const user = i < 0 ? decoded : decoded.slice(0, i);
  const pass = i < 0 ? "" : decoded.slice(i + 1);
  const caller = req.ip ?? "";
  if (logins.blocked(caller)) return "blocked";
  if (safeEqual(user, ADMIN_USER) && safeEqual(pass, ADMIN_PASSWORD)) return "ok";
  const wrong = crypto.createHash("sha256").update(decoded).digest("hex");
  if (lastWrong.get(caller) !== wrong) {
    logins.fail(caller);
    if (lastWrong.size > 10000) lastWrong.clear();
    lastWrong.set(caller, wrong);
  }
  return "wrong";
}

/**
 * Protects the dashboard/API when ADMIN_USER + ADMIN_PASSWORD are set. Left as a no-op
 * otherwise, since a fresh install with nothing configured should still be usable.
 */
export function dashboardAuth(req: Request, res: Response, next: NextFunction): void {
  if (!ADMIN_USER || !ADMIN_PASSWORD) return next();
  const login = checkLogin(req);
  if (login === "ok") return next();
  if (login === "blocked") {
    res.setHeader("Retry-After", "900");
    return void res.status(429).end("Too many wrong logins. Try again in 15 minutes.");
  }
  res.setHeader("WWW-Authenticate", 'Basic realm="Channel-Hub"');
  res.status(401).end("Authentication required");
}

function hasStreamToken(req: Request): boolean {
  return !!STREAM_TOKEN && typeof req.query.token === "string" && safeEqual(req.query.token, STREAM_TOKEN);
}

/**
 * Protects the streams. At home they are open unless STREAM_TOKEN is set, since most IPTV clients and HDHomeRun-style
 * discovery can't prompt for a login; generated M3U/lineup URLs carry the token, so configured clients just work.
 * A request from outside always needs the token, or the dashboard login (the browser sends it on the Watch page).
 */
export function streamAuth(req: Request, res: Response, next: NextFunction): void {
  if (hasStreamToken(req)) return next();
  if (isFromHome(req) ? !STREAM_TOKEN : checkLogin(req) === "ok") return next();
  res.status(401).end("Missing or invalid stream token");
}

/**
 * Protects the playlist and the lineup, which hand out the stream token. Open at home, where players find channels
 * by themselves; from outside they need the token or the dashboard login.
 */
export function listAuth(req: Request, res: Response, next: NextFunction): void {
  if (hasStreamToken(req) || isFromHome(req) || checkLogin(req) === "ok") return next();
  res.status(401).end("Missing or invalid stream token");
}

export function withStreamToken(url: string): string {
  if (!STREAM_TOKEN) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(STREAM_TOKEN)}`;
}

export const authEnabled = !!(ADMIN_USER && ADMIN_PASSWORD);
