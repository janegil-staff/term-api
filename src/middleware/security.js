// src/middleware/security.js
import { timingSafeEqual } from "node:crypto";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { HttpError } from "../lib/HttpError.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const PROXY_SECRET_HEADER = "x-term-proxy-secret";
const CLIENT_IP_HEADER = "x-term-client-ip";

function secretMatches(value) {
  if (typeof value !== "string") return false;
  const a = Buffer.from(value);
  const b = Buffer.from(env.proxySecret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * When PROXY_SECRET is set (production), the API only accepts requests that come
 * through term-web (Vercel), which adds the shared secret and the visitor's real IP.
 * Direct calls to the DigitalOcean URL are refused, except the health check.
 * Sets req.clientIp, which the rate limiters use.
 */
export function proxyGate(req, res, next) {
  if (!env.proxySecret) {
    req.clientIp = req.ip;
    return next();
  }
  if (req.path === "/health") return next();
  if (!secretMatches(req.get(PROXY_SECRET_HEADER))) {
    throw new HttpError(403, "Direct API access is not allowed", "PROXY_REQUIRED");
  }
  req.clientIp = req.get(CLIENT_IP_HEADER)?.split(",")[0].trim() || req.ip;
  next();
}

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

const keyGenerator = (req) => ipKeyGenerator(req.clientIp || req.ip || "unknown");

// Tests send many requests from one address; they turn limits on only to test them (TEST_RATE_LIMITS=1)
const skip = () => env.nodeEnv === "test" && process.env.TEST_RATE_LIMITS !== "1";

/** Brute-force protection on the sign-in steps (per visitor IP; accounts also lock after 5 failures). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  keyGenerator,
  skip,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Try again in a few minutes.", code: "RATE_LIMITED" },
});

export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  keyGenerator,
  skip,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests", code: "RATE_LIMITED" },
});

/** Sample data jobs are heavy: a few per superadmin IP is plenty. */
export const sampleDataLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  keyGenerator,
  skip,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many sample data changes. Try again in a few minutes.", code: "RATE_LIMITED" },
});
