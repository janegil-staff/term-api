// src/lib/session-token.js
// JWT helpers for session and pending-2FA tokens.
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "term_session";
export const PENDING_COOKIE = "term_2fa_pending";
export const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours
export const PENDING_TTL_SECONDS = 60 * 5; // 5 minutes to enter the 2FA code

function secretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must be set and at least 32 characters long");
  }
  return new TextEncoder().encode(secret);
}

/**
 * @param {{ sub: string, role: string, mfa: boolean, tv: number }} claims
 */
export async function signSession({ sub, role, mfa, tv, guest = false }) {
  return new SignJWT({ typ: "session", role, mfa, tv, ...(guest ? { guest: true } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySession(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (payload.typ !== "session" || typeof payload.sub !== "string") return null;
    return {
      sub: payload.sub,
      role: String(payload.role),
      mfa: payload.mfa === true,
      tv: Number(payload.tv) || 0,
    };
  } catch {
    return null;
  }
}

/** Short-lived token proving the password step passed; only valid for the 2FA step. */
export async function signPending({ sub, tv }) {
  return new SignJWT({ typ: "2fa_pending", tv })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(`${PENDING_TTL_SECONDS}s`)
    .sign(secretKey());
}

export async function verifyPending(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (payload.typ !== "2fa_pending" || typeof payload.sub !== "string") return null;
    return { sub: payload.sub, tv: Number(payload.tv) || 0 };
  } catch {
    return null;
  }
}
