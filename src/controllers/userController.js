// src/controllers/userController.js
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";
import { recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { ROLES, canManageRole } from "../lib/roles.js";
import { companyIdOf } from "../middleware/auth.js";
import { Company } from "../models/Company.js";
import { User, emptyTwoFactor, toPublicUser } from "../models/User.js";
import { BCRYPT_ROUNDS, passwordSchema } from "./authController.js";
import { uniqueUsernameFor } from "../lib/usernames.js";
import { clearInvite, newInvite, sendAccountEmail, unusablePasswordHash } from "../lib/invites.js";

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");
const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Login name must be at least 3 characters")
  .max(64)
  .regex(/^[a-z0-9._-]+$/, "Login name can only contain letters, numbers, dot, dash and underscore");

const locationAccessSchema = z.object({
  all: z.boolean(),
  locations: z.array(objectId).max(500).default([]),
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
  username: username.optional(), // made from the email when left out
  email: z.email().trim().toLowerCase().max(254),
  password: passwordSchema.optional(), // left out: the user gets an invitation to choose one
  role: z.enum(ROLES),
  companyId: objectId.optional(),
  locationAccess: locationAccessSchema.optional(),
});

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    username,
    email: z.email().trim().toLowerCase().max(254),
    password: passwordSchema,
    role: z.enum(ROLES),
    active: z.boolean(),
    companyId: objectId.nullable(),
    locationAccess: locationAccessSchema,
  })
  .partial();

const isSelf = (a, b) => String(a._id) === String(b._id);

/** Throws if the company has no free license. Superadmins never use a license. */
async function assertLicenseAvailable(companyId, excludeUserId) {
  const company = await Company.findById(companyId);
  if (!company) throw new HttpError(400, "Company not found", "COMPANY_NOT_FOUND");
  const filter = { company: company._id, active: true, role: { $ne: "superadmin" }, guest: { $ne: true } };
  if (excludeUserId) filter._id = { $ne: excludeUserId };
  const used = await User.countDocuments(filter);
  if (used >= company.maxUsers) {
    throw new HttpError(409, `${company.name} has used all ${company.maxUsers} user licenses`, "NO_LICENSES");
  }
  return company;
}

/** Prevents removing, disabling or demoting the last active superadmin. */
async function assertNotLastSuperadmin(target) {
  if (target.role !== "superadmin" || !target.active) return;
  const others = await User.countDocuments({ _id: { $ne: target._id }, role: "superadmin", active: true });
  if (others === 0) throw new HttpError(409, "There must be at least one active superadmin", "LAST_SUPERADMIN");
}

/** Loads a user the actor may see — same company unless superadmin. Hidden users are a 404, not a 403. */
async function loadVisibleUser(actor, id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "User not found", "NOT_FOUND");
  const target = await User.findById(id).populate("company", "name");
  if (!target) throw new HttpError(404, "User not found", "NOT_FOUND");
  if (actor.role !== "superadmin" && companyIdOf(target) !== companyIdOf(actor)) {
    throw new HttpError(404, "User not found", "NOT_FOUND");
  }
  return target;
}

function assertCanManage(actor, target) {
  if (isSelf(actor, target)) return;
  if (!canManageRole(actor.role, target.role)) {
    throw new HttpError(403, "You can't manage users with this role", "FORBIDDEN");
  }
}

async function licenseSummary(companyId) {
  if (!companyId) return null;
  const company = await Company.findById(companyId);
  if (!company) return null;
  const used = await User.countDocuments({ company: company._id, active: true, role: { $ne: "superadmin" }, guest: { $ne: true } });
  return { company: company.name, used, max: company.maxUsers, available: Math.max(0, company.maxUsers - used) };
}

// GET /api/users?company=<id>&q=<search>
export async function listUsers(req, res) {
  const actor = req.user;
  const filter = {};

  if (actor.role === "superadmin") {
    const company = req.query.company;
    if (typeof company === "string" && mongoose.isValidObjectId(company)) filter.company = company;
  } else {
    filter.company = companyIdOf(actor);
  }

  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: rx }, { username: rx }, { email: rx }];
  }

  const users = await User.find(filter).populate("company", "name").sort({ name: 1 }).limit(500);
  res.json({
    users: users.map(toPublicUser),
    license: await licenseSummary(filter.company ?? companyIdOf(actor)),
  });
}

// POST /api/users
export async function createUser(req, res) {
  const actor = req.user;
  const input = createSchema.parse(req.body ?? {});

  if (!canManageRole(actor.role, input.role)) {
    throw new HttpError(403, "You can't create users with this role", "FORBIDDEN");
  }

  let companyId = null;
  if (input.role !== "superadmin") {
    companyId = actor.role === "superadmin" ? input.companyId : companyIdOf(actor);
    if (!companyId) throw new HttpError(400, "Choose a company", "COMPANY_REQUIRED");
    await assertLicenseAvailable(companyId);
  }

  const user = new User({
    name: input.name,
    username: input.username ?? (await uniqueUsernameFor(input.email)),
    email: input.email,
    passwordHash: input.password ? await bcrypt.hash(input.password, BCRYPT_ROUNDS) : await unusablePasswordHash(),
    role: input.role,
    company: companyId,
    locationAccess: input.locationAccess ?? { all: true, locations: [] },
  });
  const token = input.password ? null : newInvite(user);
  await user.save();
  await user.populate("company", "name");
  await recordHistory(req, { companyId, type: "user", after: toPublicUser(user) });

  // The user is created either way; the page says if the email couldn't be sent
  const email = await sendAccountEmail(user, { token, invitedBy: actor });
  res.status(201).json({ user: toPublicUser(user), email });
}

// GET /api/users/:id
export async function getUser(req, res) {
  const target = await loadVisibleUser(req.user, req.params.id);
  res.json({ user: toPublicUser(target) });
}

// PATCH /api/users/:id
export async function updateUser(req, res) {
  const actor = req.user;
  const input = updateSchema.parse(req.body ?? {});
  const target = await loadVisibleUser(actor, req.params.id);
  const self = isSelf(actor, target);

  assertCanManage(actor, target);
  if (target.guest && Object.keys(input).some((k) => k !== "active")) {
    throw new HttpError(400, "The guest account can only be turned on or off", "GUEST_ACCOUNT");
  }
  if (self && (input.role !== undefined || input.active !== undefined || input.companyId !== undefined)) {
    throw new HttpError(400, "You can't change your own role, status or company", "SELF_EDIT");
  }
  if (input.companyId !== undefined && actor.role !== "superadmin") {
    throw new HttpError(403, "Only a superadmin can move users between companies", "FORBIDDEN");
  }

  const before = toPublicUser(target);
  let signOut = false;
  const nextRole = input.role ?? target.role;

  if (input.role !== undefined && input.role !== target.role) {
    if (!canManageRole(actor.role, input.role)) throw new HttpError(403, "You can't assign this role", "FORBIDDEN");
    await assertNotLastSuperadmin(target);
    signOut = true;
  }
  if (input.active === false && target.active) {
    await assertNotLastSuperadmin(target);
    signOut = true;
  }

  // Work out the resulting company
  const currentCompany = companyIdOf(target);
  let nextCompany = currentCompany;
  if (nextRole === "superadmin") nextCompany = null;
  else if (input.companyId !== undefined) nextCompany = input.companyId;
  if (nextRole !== "superadmin" && !nextCompany) throw new HttpError(400, "Choose a company", "COMPANY_REQUIRED");

  const nextActive = input.active ?? target.active;
  const needsLicense =
    nextRole !== "superadmin" &&
    !target.guest && // the guest account doesn't use a license
    nextActive &&
    (!target.active || target.role === "superadmin" || nextCompany !== currentCompany);
  if (needsLicense) await assertLicenseAvailable(nextCompany, target._id);
  if (nextCompany !== currentCompany) signOut = true;

  if (input.name !== undefined) target.name = input.name;
  if (input.username !== undefined) target.username = input.username;
  if (input.email !== undefined) target.email = input.email;
  if (input.locationAccess !== undefined) target.locationAccess = input.locationAccess;
  if (input.password !== undefined) {
    target.passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    clearInvite(target); // a password chosen by the admin replaces a pending invitation
    signOut = true;
  }
  target.role = nextRole;
  target.active = nextActive;
  target.company = nextCompany;
  if (input.active === true) {
    target.lockUntil = null;
    target.failedLogins = 0;
  }
  if (signOut) target.tokenVersion += 1;

  await target.save();
  await target.populate("company", "name");
  const after = toPublicUser(target);
  if (nextCompany === currentCompany) {
    const note = input.password === undefined ? "" : "Password changed";
    await recordHistory(req, { companyId: currentCompany, type: "user", before, after, note });
  } else {
    // Each company only sees its own side of a move
    await recordHistory(req, { companyId: currentCompany, type: "user", before, note: "Moved out of the company" });
    await recordHistory(req, { companyId: nextCompany, type: "user", after, note: "Moved into the company" });
  }
  res.json({ user: after });
}

// DELETE /api/users/:id
export async function deleteUser(req, res) {
  const actor = req.user;
  const target = await loadVisibleUser(actor, req.params.id);
  if (isSelf(actor, target)) throw new HttpError(400, "You can't delete yourself", "SELF_DELETE");
  assertCanManage(actor, target);
  await assertNotLastSuperadmin(target);
  await target.deleteOne();
  await recordHistory(req, { companyId: companyIdOf(target), type: "user", before: toPublicUser(target) });
  res.json({ ok: true });
}

// POST /api/users/:id/reset-2fa — for users who lost their phone and recovery codes
export async function resetUserTwoFactor(req, res) {
  const actor = req.user;
  const target = await loadVisibleUser(actor, req.params.id);
  if (isSelf(actor, target)) {
    throw new HttpError(400, "Use your security page to change your own 2FA", "SELF_EDIT");
  }
  assertCanManage(actor, target);
  const before = toPublicUser(target);
  target.twoFactor = emptyTwoFactor();
  target.tokenVersion += 1;
  target.lockUntil = null;
  target.failedLogins = 0;
  await target.save();
  await recordHistory(req, { companyId: companyIdOf(target), type: "user", before, after: toPublicUser(target), note: "Two-factor authentication was reset" });
  res.json({ user: toPublicUser(target) });
}

// POST /api/users/:id/invite — sends a new invitation link (the old one stops working)
export async function resendInvite(req, res) {
  const actor = req.user;
  const target = await loadVisibleUser(actor, req.params.id);
  assertCanManage(actor, target);
  if (isSelf(actor, target)) throw new HttpError(400, "You already have a password", "SELF_EDIT");
  if (target.guest) throw new HttpError(400, "The guest account doesn't use invitations", "GUEST_ACCOUNT");
  if (!target.invite?.expiresAt) {
    throw new HttpError(409, `${target.name} has already chosen a password`, "NO_INVITE");
  }
  const token = newInvite(target);
  await target.save();
  const pub = toPublicUser(target);
  await recordHistory(req, { companyId: companyIdOf(target), type: "user", before: pub, after: pub, note: "A new invitation was made" });
  const email = await sendAccountEmail(target, { token, invitedBy: actor });
  res.json({ user: toPublicUser(target), email });
}
