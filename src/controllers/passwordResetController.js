// src/controllers/passwordResetController.js
// "Forgot password?": email a one-time link, then let the person choose a new password.
// The answer is the same whether or not the email belongs to an account, so the form
// can't be used to find out who has one.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { sha256 } from "../lib/crypto.js";
import { passwordChangedEmail, passwordResetEmail } from "../lib/emails.js";
import { HttpError } from "../lib/HttpError.js";
import { clearInvite, newInvite, sendAccountEmail } from "../lib/invites.js";
import { sendMail } from "../lib/mailer.js";
import { User } from "../models/User.js";
import { BCRYPT_ROUNDS, passwordSchema } from "./authController.js";

export const RESET_MINUTES = 60;
const RESEND_AFTER_MS = 60_000; // one email a minute per account, however often the form is sent

const forgotSchema = z.object({ email: z.string().trim().toLowerCase().min(1, "Enter your email").max(254) });
const tokenSchema = z.object({ token: z.string().trim().min(20, "This link isn't valid").max(200) });
const acceptSchema = tokenSchema.extend({ password: passwordSchema });

const invalid = () =>
  new HttpError(400, "This reset link isn't valid any more. Ask for a new one on the sign-in page.", "RESET_INVALID");

const resetLink = (token) => `${env.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
const recently = (sent) => sent && Date.now() - sent.getTime() < RESEND_AFTER_MS;

// POST /api/auth/forgot
export async function forgotPassword(req, res) {
  const { email } = forgotSchema.parse(req.body ?? {});
  const user = await User.findOne({ email }).populate("company", "name active");
  const usable = user && user.active && !(user.company && user.company.active === false);

  if (usable) {
    if (user.invite?.expiresAt) {
      // Never chose a password: send a fresh invitation instead
      if (!recently(user.invite.sentAt)) {
        const token = newInvite(user);
        await user.save();
        void sendAccountEmail(user, { token, invitedBy: { name: "Your TERM administrator" } });
      }
    } else if (!recently(user.passwordReset?.sentAt)) {
      const token = randomBytes(32).toString("base64url");
      user.passwordReset = {
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000),
        sentAt: new Date(),
      };
      await user.save();
      // Not awaited, so the answer takes about as long whether or not the account exists
      void sendMail({ to: user.email, ...passwordResetEmail({ name: user.name, link: resetLink(token), minutes: RESET_MINUTES }) });
    }
  }
  res.json({ ok: true });
}

async function findByResetToken(token) {
  const user = await User.findOne({ "passwordReset.tokenHash": sha256(token) })
    .select("+passwordReset.tokenHash")
    .populate("company", "name active");
  if (!user || !user.active || (user.company && user.company.active === false)) throw invalid();
  if (!user.passwordReset?.expiresAt || user.passwordReset.expiresAt < new Date()) throw invalid();
  return user;
}

// POST /api/auth/reset/check — which account the link is for
export async function checkReset(req, res) {
  const { token } = tokenSchema.parse(req.body ?? {});
  const user = await findByResetToken(token);
  res.json({ name: user.name, email: user.email });
}

// POST /api/auth/reset/accept — sets the new password and signs out every session
export async function acceptReset(req, res) {
  const { token, password } = acceptSchema.parse(req.body ?? {});
  const user = await findByResetToken(token);
  user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  user.passwordReset = { tokenHash: null, expiresAt: null, sentAt: null };
  clearInvite(user);
  user.failedLogins = 0;
  user.lockUntil = null;
  user.tokenVersion += 1;
  await user.save();
  void sendMail({ to: user.email, ...passwordChangedEmail({ name: user.name, email: user.email, signInUrl: `${env.appUrl}/login` }) });
  res.json({ ok: true, email: user.email });
}
