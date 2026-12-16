// src/lib/usernames.js
// People sign in with their email. Every user still has an internal username (used in logs),
// made from the email when none is given: kari.nordmann@firma.no → kari.nordmann (or kari.nordmann-2).
import { User } from "../models/User.js";

export async function uniqueUsernameFor(email) {
  const base =
    email
      .split("@")[0]
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/æ/g, "ae")
      .replace(/ø/g, "o")
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[-._]+|[-._]+$/g, "")
      .slice(0, 50) || "user";
  const padded = base.length < 3 ? `${base}-user` : base;
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? padded : `${padded}-${n}`;
    if (!(await User.exists({ username: candidate }))) return candidate;
  }
  return `${padded}-${Date.now().toString(36)}`;
}
