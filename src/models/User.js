// src/models/User.js
import mongoose from "mongoose";
import { ROLES } from "../lib/roles.js";

const twoFactorSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    secretEnc: { type: String, default: null }, // AES-256-GCM encrypted base32 secret
    pendingSecretEnc: { type: String, default: null }, // secret during setup, before it's confirmed
    recoveryCodeHashes: { type: [String], default: [] },
    lastUsedStep: { type: Number, default: 0 }, // blocks reuse of the same TOTP code
    enabledAt: { type: Date, default: null },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 64 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true, default: "user" },
    // null only for superadmins, who work across all companies
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", default: null, index: true },
    // Mirrors "Can access" in the old app — locations are migrated later
    locationAccess: {
      all: { type: Boolean, default: true },
      locations: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }],
    },
    active: { type: Boolean, default: true },
    // The shared read-only account behind "Continue as guest" (sample company only)
    guest: { type: Boolean, default: false },
    failedLogins: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 }, // bump to sign out all sessions
    twoFactor: { type: twoFactorSchema, default: () => ({}) },
    lastLoginAt: { type: Date, default: null },
    // Invitation: a one-time link to choose a password. Only the token's hash is stored.
    invite: {
      tokenHash: { type: String, default: null, select: false },
      expiresAt: { type: Date, default: null },
      sentAt: { type: Date, default: null },
    },
    // "Forgot password?": a one-time link valid for an hour. Only the token's hash is stored.
    passwordReset: {
      tokenHash: { type: String, default: null, select: false },
      expiresAt: { type: Date, default: null },
      sentAt: { type: Date, default: null },
    },
    lastSeenAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.pre("validate", function () {
  if (this.role !== "superadmin" && !this.company) {
    this.invalidate("company", "Company is required for non-superadmin users");
  }
});

export const User = mongoose.models.User || mongoose.model("User", userSchema);

export function emptyTwoFactor() {
  return {
    enabled: false,
    secretEnc: null,
    pendingSecretEnc: null,
    recoveryCodeHashes: [],
    lastUsedStep: 0,
    enabledAt: null,
  };
}

export function toPublicUser(u) {
  const company = u.company && typeof u.company === "object" && "name" in u.company
    ? { id: String(u.company._id), name: u.company.name, currency: u.company.currency ?? "NOK" }
    : u.company
      ? { id: String(u.company), name: null }
      : null;

  return {
    id: String(u._id),
    name: u.name,
    username: u.username,
    email: u.email,
    role: u.role,
    company,
    locationAccess: { all: u.locationAccess?.all ?? true, locations: (u.locationAccess?.locations ?? []).map(String) },
    active: u.active,
    guest: Boolean(u.guest),
    locked: Boolean(u.lockUntil && u.lockUntil > new Date()),
    twoFactorEnabled: Boolean(u.twoFactor?.enabled),
    recoveryCodesRemaining: u.twoFactor?.recoveryCodeHashes?.length ?? 0,
    lastLoginAt: u.lastLoginAt,
    invitePending: Boolean(u.invite?.expiresAt),
    inviteSentAt: u.invite?.sentAt ?? null,
    inviteExpired: Boolean(u.invite?.expiresAt && u.invite.expiresAt < new Date()),
    lastSeenAt: u.lastSeenAt,
    createdAt: u.createdAt,
  };
}
