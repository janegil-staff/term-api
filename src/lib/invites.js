// src/lib/invites.js
// Invitation links and the emails new users get.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { env } from "../config/env.js";
import { sha256 } from "./crypto.js";
import { inviteEmail, welcomeEmail } from "./emails.js";
import { sendMail } from "./mailer.js";

export const INVITE_DAYS = 7;

/** A password nobody knows, for invited users until they choose their own. */
export async function unusablePasswordHash() {
  return bcrypt.hash(randomBytes(32).toString("base64url"), 10);
}

/** Puts a fresh invite on the user (replacing any earlier one) and returns the raw token. Save the user after. */
export function newInvite(user) {
  const token = randomBytes(32).toString("base64url");
  user.invite = {
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60_000),
    sentAt: new Date(),
  };
  return token;
}

export function clearInvite(user) {
  user.invite = { tokenHash: null, expiresAt: null, sentAt: null };
}

export const inviteLink = (token) => `${env.appUrl}/invite?token=${encodeURIComponent(token)}`;

/** Sends the invite (with a link) or the welcome email (account ready). Returns { kind, sent, error? }. */
export async function sendAccountEmail(user, { token, invitedBy }) {
  const company = user.company && typeof user.company === "object" ? user.company.name : null;
  const message = token
    ? inviteEmail({ name: user.name, invitedBy: invitedBy.name, company, link: inviteLink(token), expiresDays: INVITE_DAYS })
    : welcomeEmail({ name: user.name, invitedBy: invitedBy.name, company, email: user.email, signInUrl: `${env.appUrl}/login` });
  const result = await sendMail({ to: user.email, ...message });
  return { kind: token ? "invite" : "welcome", to: user.email, sent: result.sent, ...(result.error ? { error: result.error } : {}) };
}
