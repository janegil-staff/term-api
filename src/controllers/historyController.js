// src/controllers/historyController.js
// The History tab: every change in the company, newest first. Read-only; entries are written by lib/history.js.
import mongoose from "mongoose";
import { z } from "zod";
import { resolveCompanyId } from "../lib/companyScope.js";
import { HttpError } from "../lib/HttpError.js";
import { hasRole } from "../lib/roles.js";
import { ADMIN_AREAS, HISTORY_ACTIONS, HISTORY_AREAS, HistoryEntry, toPublicHistoryEntry } from "../models/HistoryEntry.js";

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");
const when = z.iso.datetime({ offset: true, error: "Use a valid date and time" }).transform((v) => new Date(v));

const querySchema = z.object({
  area: z.enum(HISTORY_AREAS).optional(),
  action: z.enum(HISTORY_ACTIONS).optional(),
  user: objectId.optional(),
  entity: z.string().max(60).optional(),
  from: when.optional(), // inclusive
  to: when.optional(), // exclusive
  q: z.string().trim().max(100).optional(),
  cursor: z.string().regex(/^\d{1,16}_[0-9a-f]{24}$/, "Invalid cursor").optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const SUPERADMIN_FOR_GUESTS = "TERM administrator";
const hideName = (viewer, actor) => viewer.guest && actor.role === "superadmin";

/** The guest view is open to anyone, so it doesn't name the platform's own administrators. */
function forViewer(viewer, entry) {
  const pub = toPublicHistoryEntry(entry);
  return hideName(viewer, pub.actor) ? { ...pub, actor: { ...pub.actor, name: SUPERADMIN_FOR_GUESTS } } : pub;
}

/** Everyone who has changed something the viewer may see, with their latest name. */
async function peopleIn(scope, viewer) {
  const rows = await HistoryEntry.aggregate([
    { $match: scope },
    { $sort: { at: -1, _id: -1 } },
    { $group: { _id: "$actor.id", name: { $first: "$actor.name" }, role: { $first: "$actor.role" } } },
  ]);
  return rows
    .filter((r) => r._id)
    .map((r) => ({ id: String(r._id), name: hideName(viewer, r) ? SUPERADMIN_FOR_GUESTS : r.name, role: r.role }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

// GET /api/history?area=&action=&user=&entity=&from=&to=&q=&cursor=&limit=
// The first page also has the filter choices and the number of matches.
export async function listHistory(req, res) {
  const input = querySchema.parse(req.query ?? {});
  const companyId = new mongoose.Types.ObjectId(await resolveCompanyId(req));
  const areas = HISTORY_AREAS.filter((a) => !ADMIN_AREAS.includes(a) || hasRole(req.user.role, "admin"));
  if (input.area && !areas.includes(input.area)) throw new HttpError(403, "You don't have access to this", "FORBIDDEN");

  const scope = { company: companyId, area: { $in: areas } };
  const filter = { ...scope };
  if (input.area) filter.area = input.area;
  if (input.action) filter.action = input.action;
  if (input.user) filter["actor.id"] = new mongoose.Types.ObjectId(input.user);
  if (input.entity) filter.entityId = input.entity;
  if (input.from || input.to) filter.at = { ...(input.from && { $gte: input.from }), ...(input.to && { $lt: input.to }) };
  if (input.q) {
    const rx = new RegExp(input.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = ["ref", "title", "note", "changes.label", "changes.before", "changes.after"].map((f) => ({ [f]: rx }));
  }

  const page = { ...filter };
  if (input.cursor) {
    const [ms, id] = input.cursor.split("_");
    const at = new Date(Number(ms));
    page.$and = [{ $or: [{ at: { $lt: at } }, { at, _id: { $lt: new mongoose.Types.ObjectId(id) } }] }];
  }

  const [found, first] = await Promise.all([
    HistoryEntry.find(page).sort({ at: -1, _id: -1 }).limit(input.limit + 1),
    input.cursor ? null : Promise.all([HistoryEntry.countDocuments(filter), peopleIn(scope, req.user)]),
  ]);
  const entries = found.slice(0, input.limit);
  const last = entries.at(-1);
  res.json({
    entries: entries.map((e) => forViewer(req.user, e)),
    nextCursor: found.length > input.limit ? `${last.at.getTime()}_${last._id}` : null,
    ...(first && { total: first[0], people: first[1], areas }),
  });
}
