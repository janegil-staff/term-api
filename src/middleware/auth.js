// src/middleware/auth.js
import { HttpError } from "../lib/HttpError.js";
import { hasRole, mfaSetupRequired } from "../lib/roles.js";
import { SESSION_COOKIE, verifySession } from "../lib/session-token.js";
import { User } from "../models/User.js";

const SEEN_THROTTLE_MS = 60_000;

function readToken(req) {
  const cookie = req.cookies?.[SESSION_COOKIE];
  if (cookie) return cookie;
  const header = req.get("authorization");
  return header?.startsWith("Bearer ") ? header.slice(7) : null;
}

/**
 * Verifies the session and loads the user from the database, so disabled accounts,
 * disabled companies and bumped tokenVersions take effect immediately.
 * Sets req.user (Mongoose doc) and req.session (token claims).
 */
export function authenticate({ allowMfaPending = false } = {}) {
  return async (req, res, next) => {
    const session = await verifySession(readToken(req));
    if (!session) throw new HttpError(401, "Not authenticated", "UNAUTHENTICATED");

    const user = await User.findById(session.sub).populate("company", "name maxUsers active currency");
    const companyDisabled = user?.role !== "superadmin" && user?.company?.active === false;
    if (!user || !user.active || companyDisabled || user.tokenVersion !== session.tv) {
      throw new HttpError(401, "Your session has ended. Please sign in again.", "UNAUTHENTICATED");
    }

    if (!allowMfaPending && mfaSetupRequired(user.role, session.mfa, { guest: user.guest })) {
      throw new HttpError(403, "Two-factor authentication must be set up first", "MFA_SETUP_REQUIRED");
    }

    if (!user.lastSeenAt || Date.now() - user.lastSeenAt.getTime() > SEEN_THROTTLE_MS) {
      await User.updateOne({ _id: user._id }, { $set: { lastSeenAt: new Date() } });
    }

    req.user = user;
    req.session = session;
    next();
  };
}

export function requireRole(minRole) {
  return (req, res, next) => {
    if (!req.user) throw new HttpError(401, "Not authenticated", "UNAUTHENTICATED");
    if (!hasRole(req.user.role, minRole)) throw new HttpError(403, "You don't have access to this", "FORBIDDEN");
    next();
  };
}

export function companyIdOf(user) {
  if (!user.company) return null;
  return String(user.company._id ?? user.company);
}
