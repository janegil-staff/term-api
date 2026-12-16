// src/controllers/inviteController.js
// The invitation link from the welcome email: check it, then let the person choose a password.
import bcrypt from "bcryptjs";
import { z } from "zod";
import { sha256 } from "../lib/crypto.js";
import { HttpError } from "../lib/HttpError.js";
import { clearInvite } from "../lib/invites.js";
import { User } from "../models/User.js";
import { BCRYPT_ROUNDS, passwordSchema } from "./authController.js";

const tokenSchema = z.object({ token: z.string().trim().min(20, "This link isn't valid").max(200) });
const acceptSchema = tokenSchema.extend({ password: passwordSchema });

const invalid = () =>
  new HttpError(400, "This invitation link isn't valid any more. Ask your administrator to send a new one.", "INVITE_INVALID");

async function findInvited(token) {
  const user = await User.findOne({ "invite.tokenHash": sha256(token) })
    .select("+invite.tokenHash")
    .populate("company", "name active");
  if (!user || !user.active || (user.company && user.company.active === false)) throw invalid();
  if (!user.invite?.expiresAt || user.invite.expiresAt < new Date()) throw invalid();
  return user;
}

// POST /api/auth/invite/check — who the link is for, so the page can greet them
export async function checkInvite(req, res) {
  const { token } = tokenSchema.parse(req.body ?? {});
  const user = await findInvited(token);
  res.json({ name: user.name, email: user.email, company: user.company?.name ?? null });
}

// POST /api/auth/invite/accept — sets the password; the link can't be used again
export async function acceptInvite(req, res) {
  const { token, password } = acceptSchema.parse(req.body ?? {});
  const user = await findInvited(token);
  user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  clearInvite(user);
  user.failedLogins = 0;
  user.lockUntil = null;
  user.tokenVersion += 1;
  await user.save();
  res.json({ ok: true, email: user.email });
}
