// src/controllers/authController.js
import bcrypt from "bcryptjs";
import { z } from "zod";
import { clearAuthCookies, issuePending, issueSession } from "../lib/cookies.js";
import { HttpError } from "../lib/HttpError.js";
import { mfaSetupRequired } from "../lib/roles.js";
import { SESSION_COOKIE, verifySession } from "../lib/session-token.js";
import { User, toPublicUser } from "../models/User.js";

export const BCRYPT_ROUNDS = 12;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
export const passwordSchema = z.string().min(10, "Password must be at least 10 characters").max(200);

let dummyHash;
/** Compare against a dummy hash for unknown users so response time doesn't reveal which logins exist. */
async function burnTime(password) {
  dummyHash ??= await bcrypt.hash("term-timing-equalizer", BCRYPT_ROUNDS);
  await bcrypt.compare(password, dummyHash);
}

export function isLocked(user) {
  return Boolean(user.lockUntil && user.lockUntil > new Date());
}

/** Counts a failed password or 2FA attempt and locks the account after too many. */
export async function registerFailure(user) {
  const failed = (user.failedLogins ?? 0) + 1;
  const update =
    failed >= MAX_FAILED_ATTEMPTS
      ? { failedLogins: 0, lockUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) }
      : { failedLogins: failed };
  await User.updateOne({ _id: user._id }, { $set: update });
}

export async function markLoggedIn(user) {
  user.failedLogins = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  user.lastSeenAt = new Date();
  await user.save();
}

// People sign in with their email. "identifier" is the old field name, accepted while web and API deploy.
const loginSchema = z
  .object({
    email: z.string().trim().max(254).optional(),
    identifier: z.string().trim().max(254).optional(),
    password: z.string({ error: "Enter your password" }).min(1, "Enter your password").max(200),
  })
  .transform(({ email, identifier, password }) => ({ email: (email || identifier || "").toLowerCase(), password }))
  .refine((v) => v.email.length > 0, { message: "Enter your email", path: ["email"] });

// POST /api/auth/login
export async function login(req, res) {
  const { email, password } = loginSchema.parse(req.body ?? {});
  const user = await User.findOne({ email })
    .select("+passwordHash")
    .populate("company", "name active currency");

  const invalid = new HttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");
  if (!user) {
    await burnTime(password);
    throw invalid;
  }
  if (isLocked(user)) {
    throw new HttpError(423, `Too many attempts. Try again in ${LOCK_MINUTES} minutes.`, "LOCKED");
  }
  if (!(await bcrypt.compare(password, user.passwordHash))) {
    await registerFailure(user);
    throw invalid;
  }
  if (!user.active || (user.role !== "superadmin" && user.company?.active === false)) {
    throw new HttpError(403, "This account is disabled", "DISABLED");
  }

  if (user.twoFactor?.enabled) {
    await issuePending(res, user);
    return res.json({ requires2fa: true });
  }

  await markLoggedIn(user);
  await issueSession(res, user, { mfa: false });
  res.json({ user: toPublicUser(user), mfaSetupRequired: mfaSetupRequired(user.role, false, { guest: user.guest }) });
}

// POST /api/auth/logout   body: { everywhere?: true } signs out all devices
export async function logout(req, res) {
  if (req.body?.everywhere === true) {
    const session = await verifySession(req.cookies?.[SESSION_COOKIE]);
    // The guest account is shared, so one guest can't sign out the others
    if (session) await User.updateOne({ _id: session.sub, tokenVersion: session.tv, guest: { $ne: true } }, { $inc: { tokenVersion: 1 } });
  }
  clearAuthCookies(res);
  res.json({ ok: true });
}

// GET /api/auth/me
export async function me(req, res) {
  res.json({
    user: toPublicUser(req.user),
    mfaSetupRequired: mfaSetupRequired(req.user.role, req.session.mfa, { guest: req.user.guest }),
  });
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

// POST /api/auth/password — change own password (signs out other sessions)
export async function changePassword(req, res) {
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body ?? {});
  const user = await User.findById(req.user._id).select("+passwordHash");

  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    await registerFailure(user);
    throw new HttpError(400, "Current password is incorrect", "INVALID_PASSWORD");
  }
  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  user.tokenVersion += 1;
  await user.save();

  await issueSession(res, user, { mfa: req.session.mfa });
  res.json({ ok: true });
}
