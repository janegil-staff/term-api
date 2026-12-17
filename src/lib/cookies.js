// src/lib/cookies.js
import { env } from "../config/env.js";
import {
  PENDING_COOKIE,
  PENDING_TTL_SECONDS,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signPending,
  signSession,
} from "./session-token.js";

const baseCookie = () => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: "lax",
  path: "/",
});

/** Signs a full session for the user and sets it as an httpOnly cookie. Returns the token too (for non-browser clients). */
export async function issueSession(res, user, { mfa }) {
  const token = await signSession({
    sub: String(user._id),
    role: user.role,
    mfa: Boolean(mfa),
    tv: user.tokenVersion,
    guest: Boolean(user.guest),
  });
  res.cookie(SESSION_COOKIE, token, { ...baseCookie(), maxAge: SESSION_TTL_SECONDS * 1000 });
  res.clearCookie(PENDING_COOKIE, baseCookie());
  return token;
}

export async function issuePending(res, user) {
  const token = await signPending({ sub: String(user._id), tv: user.tokenVersion });
  res.cookie(PENDING_COOKIE, token, { ...baseCookie(), maxAge: PENDING_TTL_SECONDS * 1000 });
}

export function clearAuthCookies(res) {
  res.clearCookie(SESSION_COOKIE, baseCookie());
  res.clearCookie(PENDING_COOKIE, baseCookie());
}
