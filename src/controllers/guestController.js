// src/controllers/guestController.js
// "Continue as guest" on the sign-in page: look around the sample company without an account.
// Guests are read-only and can't change anything about the shared account.
import { HttpError } from "../lib/HttpError.js";
import { issueSession } from "../lib/cookies.js";
import { guestEnabled, guestUser, sampleCompanyForGuests } from "../lib/guest.js";
import { toPublicUser, User } from "../models/User.js";
import { markLoggedIn } from "./authController.js";

// GET /api/auth/guest — whether the sign-in page should offer it
export async function guestAvailable(req, res) {
  const company = guestEnabled() ? await sampleCompanyForGuests() : null;
  const disabled = company && (await User.exists({ company: company._id, guest: true, active: false }));
  const available = Boolean(company) && !disabled;
  res.json({ available, company: available ? company.name : null });
}

// POST /api/auth/guest
export async function guestLogin(req, res) {
  const user = await guestUser();
  if (!user) throw new HttpError(404, "Guest access isn't available right now", "GUEST_UNAVAILABLE");
  await markLoggedIn(user);
  await issueSession(res, user, { mfa: false });
  res.json({ user: toPublicUser(user), mfaSetupRequired: false });
}

/** Middleware: account changes aren't allowed on the shared guest account. */
export function notGuest(req, res, next) {
  if (req.user?.guest) throw new HttpError(403, "Guests can't change account settings", "GUEST_READ_ONLY");
  next();
}
