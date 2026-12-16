// src/lib/guest.js
// "Continue as guest": one shared read-only account in the sample company.
// It's created on first use and removed with the sample company.
import { Company } from "../models/Company.js";
import { User } from "../models/User.js";
import { unusablePasswordHash } from "./invites.js";

// Set GUEST_LOGIN_ENABLED=false to turn it off. Disabling the Guest user in Admin → Users also does.
export const guestEnabled = () => process.env.GUEST_LOGIN_ENABLED !== "false";

export function sampleCompanyForGuests() {
  return Company.findOne({ sample: true, active: true }).sort({ createdAt: -1 });
}

/** The guest user of the sample company, or null when guest login isn't available. */
export async function guestUser() {
  if (!guestEnabled()) return null;
  const company = await sampleCompanyForGuests();
  if (!company) return null;
  const existing = await User.findOne({ company: company._id, guest: true }).populate("company", "name active currency");
  if (existing) return existing.active ? existing : null;
  const id = String(company._id);
  const user = await User.create({
    name: "Guest",
    username: `guest-${id}`,
    email: `guest-${id}@guest.invalid`, // never receives mail; nobody can sign in with a password
    passwordHash: await unusablePasswordHash(),
    role: "readonly",
    company: company._id,
    guest: true,
  });
  return user.populate("company", "name active currency");
}
