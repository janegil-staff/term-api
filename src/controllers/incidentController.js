// src/controllers/incidentController.js
import mongoose from "mongoose";
import { z } from "zod";
import { INCIDENT_STATUSES, INCIDENT_TYPES, keysOf } from "../lib/assessmentOptions.js";
import { resolveCompanyId } from "../lib/companyScope.js";
import { checkLocations, loadStructure } from "../lib/companyStructure.js";
import { recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { hasRole } from "../lib/roles.js";
import { createNumbered } from "../lib/sequence.js";
import { loadStrategySettings } from "../lib/strategyStore.js";
import { Insurer } from "../models/CompanyStructure.js";
import { Incident, toPublicIncident } from "../models/Incident.js";
import { RiskScenario, formatRef } from "../models/RiskScenario.js";
import { toPublicStrategy } from "../models/StrategySettings.js";
import { User } from "../models/User.js";

const MAX_INCIDENTS = 10000;

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");
const money = z.coerce.number().min(0, "Amounts can't be negative").max(1e15).default(0);
const text = z.string().trim().max(5000).default("");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");

const incidentSchema = z.object({
  reference: z.string().trim().max(100).default(""),
  type: z.enum(keysOf(INCIDENT_TYPES)).default("claim"),
  status: z.enum(keysOf(INCIDENT_STATUSES)).default("open"),
  owner: objectId.nullable().optional(),
  dateIncurred: isoDate,
  dateReported: isoDate,
  exposure: z.string().nullable().optional(),
  scenario: objectId.nullable().optional(),
  locations: z.array(objectId).max(500).default([]),
  description: text,
  causes: text,
  controlSystems: text,
  controlQuality: z.string().nullable().optional(),
  consequence: text,
  paidLoss: money,
  lossReserves: money,
  insurerId: objectId.nullable().optional(),
  insurer: z.string().trim().max(200).default(""),
  retainedLoss: money,
  gain: money,
});

const toDate = (iso) => new Date(`${iso}T00:00:00Z`);

const canDelete = (user, incident) =>
  hasRole(user.role, "admin") || (incident?.createdBy && String(incident.createdBy) === String(user._id));

async function findIncident(req, companyId) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Incident not found", "NOT_FOUND");
  const incident = await Incident.findOne({ _id: id, company: companyId });
  if (!incident) throw new HttpError(404, "Incident not found", "NOT_FOUND");
  return incident;
}

/** Checks dates, amounts, keys and links, and returns the fields to store. */
async function toFields(input, companyId, existing = null) {
  const fail = (msg) => {
    throw new HttpError(400, msg, "VALIDATION");
  };
  const strategy = toPublicStrategy(await loadStrategySettings(companyId));

  if (input.dateReported < input.dateIncurred) fail("The reported date can't be before the incident happened");
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10); // allows for time zones ahead of UTC
  if (input.dateIncurred > tomorrow) fail("The incident date can't be in the future");
  if (input.exposure && !strategy.exposures.some((e) => e.key === input.exposure)) fail("Choose a valid risk exposure");
  if (input.controlQuality && !strategy.controlQualities.some((q) => q.key === input.controlQuality)) fail("Choose a valid quality of control");

  if (input.owner && !(await User.countDocuments({ _id: input.owner, company: companyId, guest: { $ne: true } }))) fail("The owner must belong to the company");
  if (input.scenario && !(await RiskScenario.exists({ _id: input.scenario, company: companyId }))) fail("That risk scenario wasn't found");

  if (input.insurerId && !(await Insurer.exists({ _id: input.insurerId, company: companyId }))) fail("That insurer wasn't found");
  const locations = await checkLocations(input.locations, companyId);

  const isClaim = input.type === "claim";
  const insured = Boolean(input.insurerId || input.insurer);
  const incurred = input.paidLoss + input.lossReserves;
  if (isClaim && insured && input.retainedLoss > incurred) fail("Retained loss can't be more than the incurred loss");

  const status = isClaim ? input.status : "closed";
  const wasClosed = existing?.status === "closed" && existing?.type === "claim";
  return {
    ...input,
    status,
    owner: input.owner ?? null,
    exposure: input.exposure || null,
    scenario: input.scenario ?? null,
    locations,
    controlQuality: input.controlQuality || null,
    dateIncurred: toDate(input.dateIncurred),
    dateReported: toDate(input.dateReported),
    // Keep only the amounts that apply to the type
    paidLoss: isClaim ? input.paidLoss : 0,
    lossReserves: isClaim ? input.lossReserves : 0,
    insurerId: isClaim ? input.insurerId ?? null : null,
    insurer: isClaim && !input.insurerId ? input.insurer : "",
    retainedLoss: isClaim && insured ? input.retainedLoss : 0,
    gain: input.type === "success" ? input.gain : 0,
    closedAt: isClaim && status === "closed" ? (wasClosed ? existing.closedAt : new Date()) : null,
  };
}

const respondOne = (req, res, incident, status = 200) =>
  res.status(status).json({ incident: { ...toPublicIncident(incident), canDelete: Boolean(canDelete(req.user, incident)) } });

/* ---------- handlers ---------- */

// GET /api/incidents — incidents plus what the page needs to show and edit them
export async function listIncidents(req, res) {
  const companyId = await resolveCompanyId(req);
  const [settings, incidents, users, scenarios, structure] = await Promise.all([
    loadStrategySettings(companyId),
    Incident.find({ company: companyId }).sort({ dateIncurred: -1, ref: -1 }).limit(MAX_INCIDENTS),
    User.find({ company: companyId, role: { $ne: "superadmin" }, guest: { $ne: true } }).select("name active").sort({ name: 1 }),
    RiskScenario.find({ company: companyId }).select("ref description exposure locations").sort({ ref: -1 }),
    loadStructure(companyId),
  ]);
  res.json({
    incidents: incidents.map((i) => ({ ...toPublicIncident(i), canDelete: Boolean(canDelete(req.user, i)) })),
    strategy: toPublicStrategy(settings),
    people: users.map((u) => ({ id: String(u._id), name: u.name, active: u.active })),
    scenarios: scenarios.map((s) => ({
      id: String(s._id),
      refLabel: formatRef(s.ref),
      description: s.description,
      exposure: s.exposure,
      locations: (s.locations ?? []).map(String),
    })),
    structure,
    canEdit: hasRole(req.user.role, "user"),
  });
}

// GET /api/incidents/:id
export async function getIncident(req, res) {
  const companyId = await resolveCompanyId(req);
  respondOne(req, res, await findIncident(req, companyId));
}

// POST /api/incidents
export async function createIncident(req, res) {
  const input = incidentSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const fields = await toFields(input, companyId);
  const incident = await createNumbered(Incident, {
    ...fields,
    company: companyId,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await recordHistory(req, { companyId, type: "incident", after: toPublicIncident(incident) });
  respondOne(req, res, incident, 201);
}

// PUT /api/incidents/:id
export async function updateIncident(req, res) {
  const input = incidentSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const incident = await findIncident(req, companyId);
  const before = toPublicIncident(incident);
  incident.set({ ...(await toFields(input, companyId, incident)), updatedBy: req.user._id });
  await incident.save();
  await recordHistory(req, { companyId, type: "incident", before, after: toPublicIncident(incident) });
  respondOne(req, res, incident);
}

// DELETE /api/incidents/:id
export async function deleteIncident(req, res) {
  const companyId = await resolveCompanyId(req);
  const incident = await findIncident(req, companyId);
  if (!canDelete(req.user, incident)) {
    throw new HttpError(403, "Only admins or the person who registered it can delete this incident", "FORBIDDEN");
  }
  await incident.deleteOne();
  await recordHistory(req, { companyId, type: "incident", before: toPublicIncident(incident) });
  res.json({ ok: true });
}
