// src/controllers/twoFactorController.js
import bcrypt from "bcryptjs";
import { z } from "zod";
import { issueSession } from "../lib/cookies.js";
import { decrypt, encrypt, generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode } from "../lib/crypto.js";
import { HttpError } from "../lib/HttpError.js";
import { mfaRequired } from "../lib/roles.js";
import { PENDING_COOKIE, verifyPending } from "../lib/session-token.js";
import { generateTotpSecret, otpauthQrDataUrl, otpauthUri, verifyTotp } from "../lib/totp.js";
import { User, emptyTwoFactor, toPublicUser } from "../models/User.js";
import { isLocked, markLoggedIn, registerFailure } from "./authController.js";

const codeSchema = z.object({ code: z.string().trim().min(6).max(20) });

/** Checks a TOTP code against the user's active secret and records the step to block replay. */
function checkTotp(user, code) {
  if (!user.twoFactor?.enabled || !user.twoFactor.secretEnc) return false;
  const step = verifyTotp(code, decrypt(user.twoFactor.secretEnc), user.twoFactor.lastUsedStep);
  if (step === null) return false;
  user.twoFactor.lastUsedStep = step;
  return true;
}

/** Consumes a one-time recovery code. */
function useRecoveryCode(user, code) {
  if (normalizeRecoveryCode(code).length !== 10) return false;
  const hash = hashRecoveryCode(code);
  const idx = user.twoFactor.recoveryCodeHashes.indexOf(hash);
  if (idx === -1) return false;
  user.twoFactor.recoveryCodeHashes.splice(idx, 1);
  return true;
}

// POST /api/auth/2fa/verify — second sign-in step (TOTP or recovery code)
export async function verifyLogin(req, res) {
  const { code } = codeSchema.parse(req.body ?? {});
  const pending = await verifyPending(req.cookies?.[PENDING_COOKIE]);
  const expired = new HttpError(401, "Your sign-in expired. Please start again.", "PENDING_EXPIRED");
  if (!pending) throw expired;

  const user = await User.findById(pending.sub).populate("company", "name active");
  if (!user || !user.active || user.tokenVersion !== pending.tv || !user.twoFactor?.enabled) throw expired;
  if (isLocked(user)) throw new HttpError(423, "Too many attempts. Try again later.", "LOCKED");

  let usedRecoveryCode = false;
  if (!checkTotp(user, code)) {
    usedRecoveryCode = useRecoveryCode(user, code);
    if (!usedRecoveryCode) {
      await registerFailure(user);
      throw new HttpError(401, "That code isn't valid", "INVALID_CODE");
    }
  }

  await markLoggedIn(user); // also saves lastUsedStep / the consumed recovery code
  await issueSession(res, user, { mfa: true });
  res.json({
    user: toPublicUser(user),
    usedRecoveryCode,
    recoveryCodesRemaining: user.twoFactor.recoveryCodeHashes.length,
  });
}

// POST /api/auth/2fa/setup — creates a new secret and returns the QR code
export async function setup(req, res) {
  const user = req.user;
  if (user.twoFactor?.enabled) throw new HttpError(409, "Two-factor is already enabled", "ALREADY_ENABLED");

  const secret = generateTotpSecret();
  user.twoFactor.pendingSecretEnc = encrypt(secret);
  await user.save();

  const uri = otpauthUri(user.username, secret);
  res.json({ secret, uri, qr: await otpauthQrDataUrl(uri) });
}

// POST /api/auth/2fa/enable — confirms the first code and turns 2FA on
export async function enable(req, res) {
  const { code } = codeSchema.parse(req.body ?? {});
  const user = req.user;
  if (user.twoFactor?.enabled) throw new HttpError(409, "Two-factor is already enabled", "ALREADY_ENABLED");
  if (!user.twoFactor?.pendingSecretEnc) throw new HttpError(400, "Start the setup first", "NO_PENDING_SECRET");

  const secretEnc = user.twoFactor.pendingSecretEnc;
  const step = verifyTotp(code, decrypt(secretEnc), 0);
  if (step === null) {
    throw new HttpError(400, "That code isn't valid. Check the time on your phone and try again.", "INVALID_CODE");
  }

  const recoveryCodes = generateRecoveryCodes();
  user.twoFactor = {
    enabled: true,
    secretEnc,
    pendingSecretEnc: null,
    recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
    lastUsedStep: step,
    enabledAt: new Date(),
  };
  user.tokenVersion += 1; // sign out any session that didn't pass 2FA
  await user.save();

  await issueSession(res, user, { mfa: true });
  res.json({ recoveryCodes, user: toPublicUser(user) });
}

const disableSchema = z.object({
  password: z.string().min(1).max(200),
  code: z.string().trim().min(6).max(20),
});

// POST /api/auth/2fa/disable — only for roles where 2FA is optional
export async function disable(req, res) {
  const { password, code } = disableSchema.parse(req.body ?? {});
  if (mfaRequired(req.user.role)) {
    throw new HttpError(403, "Your role requires two-factor authentication", "MFA_REQUIRED");
  }
  const user = await User.findById(req.user._id).select("+passwordHash");
  if (!user.twoFactor?.enabled) throw new HttpError(400, "Two-factor is not enabled", "NOT_ENABLED");

  const passwordOk = await bcrypt.compare(password, user.passwordHash);
  if (!passwordOk || !checkTotp(user, code)) {
    await registerFailure(user);
    throw new HttpError(400, "Password or code is incorrect", "INVALID_CREDENTIALS");
  }

  user.twoFactor = emptyTwoFactor();
  user.tokenVersion += 1;
  await user.save();

  await issueSession(res, user, { mfa: false });
  res.json({ user: toPublicUser(user) });
}

// POST /api/auth/2fa/recovery-codes — new set of recovery codes (old ones stop working)
export async function regenerateRecoveryCodes(req, res) {
  const { code } = codeSchema.parse(req.body ?? {});
  const user = req.user;
  if (!checkTotp(user, code)) {
    await registerFailure(user);
    throw new HttpError(400, "That code isn't valid", "INVALID_CODE");
  }
  const recoveryCodes = generateRecoveryCodes();
  user.twoFactor.recoveryCodeHashes = recoveryCodes.map(hashRecoveryCode);
  await user.save();
  res.json({ recoveryCodes });
}
