// src/middleware/security.js
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { HttpError } from "../lib/HttpError.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence on top of SameSite=Lax cookies: state-changing requests that carry
 * an Origin header must come from an allowed origin.
 */
export function originCheck(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get("origin");
  if (!origin || env.corsOrigins.includes(origin)) return next();
  throw new HttpError(403, "Cross-origin request blocked", "BAD_ORIGIN");
}

/** Brute-force protection on the sign-in steps (per IP; accounts also lock after 5 failures). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Try again in a few minutes.", code: "RATE_LIMITED" },
});

export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests", code: "RATE_LIMITED" },
});
