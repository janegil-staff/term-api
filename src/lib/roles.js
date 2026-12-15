// src/lib/roles.js
// Keep in sync with term-web/src/lib/roles.js (used there for UI only).

export const ROLES = ["superadmin", "admin", "user", "readonly"];

export const ROLE_RANK = {
  superadmin: 100,
  admin: 50,
  user: 20,
  readonly: 10,
};

export const ROLE_LABELS = {
  superadmin: "Super admin",
  admin: "Admin",
  user: "User",
  readonly: "Read only",
};

/** Roles that must have two-factor authentication before they can use the app. */
export const MFA_REQUIRED_ROLES = ["superadmin", "admin"];

export function isRole(value) {
  return typeof value === "string" && ROLES.includes(value);
}

export function hasRole(role, min) {
  return (ROLE_RANK[role] ?? 0) >= ROLE_RANK[min];
}

/** An actor may manage/assign a role only if it ranks strictly below their own (superadmin may do anything). */
export function canManageRole(actor, target) {
  if (actor === "superadmin") return true;
  return (ROLE_RANK[actor] ?? 0) > (ROLE_RANK[target] ?? 0);
}

export function mfaRequired(role) {
  return MFA_REQUIRED_ROLES.includes(role);
}

/** True when the session belongs to a role that needs 2FA but hasn't passed it. */
export function mfaSetupRequired(role, sessionMfa) {
  return mfaRequired(role) && !sessionMfa;
}
