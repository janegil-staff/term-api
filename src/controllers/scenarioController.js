// src/controllers/scenarioController.js
import mongoose from "mongoose";
import { z } from "zod";
import { POTENTIAL_EFFECTS, RECOMMENDATION_STATUSES, RISK_TREATMENTS, keysOf } from "../lib/assessmentOptions.js";
import { resolveCompanyId } from "../lib/companyScope.js";
import { checkLocations, loadStructure } from "../lib/companyStructure.js";
import { affected, recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { evaluateRecommendation, evaluateScenario } from "../lib/riskMath.js";
import { incidentAmounts } from "../lib/incidentMath.js";
import { hasRole } from "../lib/roles.js";
import { createNumbered } from "../lib/sequence.js";
import { loadStrategySettings } from "../lib/strategyStore.js";
import { BusinessImpact } from "../models/BusinessImpact.js";
import { Incident } from "../models/Incident.js";
import { RiskScenario, formatRef, toPublicScenario } from "../models/RiskScenario.js";
import { ScenarioCorrelation } from "../models/ScenarioCorrelation.js";
import { toPublicStrategy } from "../models/StrategySettings.js";
import { User } from "../models/User.js";

const MAX_SCENARIOS = 5000;

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");
const money = z.coerce.number().min(0, "Can't be negative").max(1e15);
const text = z.string().trim().max(5000).default("");

const recommendationSchema = z.object({
  id: objectId.optional(),
  name: z.string().trim().min(1, "Give the recommendation a name").max(200),
  status: z.enum(keysOf(RECOMMENDATION_STATUSES)).default("assigned"),
  treatment: z.enum(keysOf(RISK_TREATMENTS)).default("loss_prevention"),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").nullable().optional(),
  description: text,
  responsible: objectId.nullable().optional(),
  targetProbability: z.string(),
  targetMultiplier: z.coerce.number().min(0).max(1000).default(1),
  targetSeverity: z.string(),
  targetLoss: money.default(0),
  targetNetIncomeLoss: money.default(0),
  implementationCost: money.default(0),
  annualOperationCost: money.default(0),
  lifetimeYears: z.coerce.number().min(0).max(100).default(1),
  discountRate: z.coerce.number().min(0).max(100).default(5),
});

const scenarioSchema = z.object({
  owner: objectId.nullable().optional(),
  exposure: z.string(),
  locations: z.array(objectId).max(500).default([]),
  description: text,
  causes: text,
  currentControl: text,
  controlQuality: z.string().nullable().optional(),
  impact: text,
  potentialEffect: z.enum(keysOf(POTENTIAL_EFFECTS)).default("hazard"),
  lossEstimate: money.default(0),
  netIncomeLoss: money.default(0),
  probability: z.string(),
  multiplier: z.coerce.number().min(0).max(1000).default(1),
  severity: z.string(),
  recommendations: z.array(recommendationSchema).max(50, "At most 50 recommendations per scenario").default([]),
});

/* ---------- helpers ---------- */

async function context(req) {
  const companyId = await resolveCompanyId(req);
  const settings = await loadStrategySettings(companyId);
  return { companyId, strategy: toPublicStrategy(settings) };
}

async function companyPeople(companyId) {
  const users = await User.find({ company: companyId, role: { $ne: "superadmin" }, guest: { $ne: true } })
    .select("name active")
    .sort({ name: 1 });
  return users.map((u) => ({ id: String(u._id), name: u.name, active: u.active }));
}

/**
 * Linked incidents per scenario: how many, total incurred loss of claims, and the
 * average loss per year since the first linked incident (like "Annual Incident Loss" in the old app).
 */
async function incidentSummaries(companyId, scenarioIds = null) {
  const filter = { company: companyId, scenario: scenarioIds ? { $in: scenarioIds } : { $ne: null } };
  const incidents = await Incident.find(filter).select("scenario type paidLoss lossReserves insurer insurerId retainedLoss gain dateIncurred");
  const thisYear = new Date().getUTCFullYear();
  const byScenario = new Map();
  for (const i of incidents) {
    const key = String(i.scenario);
    const s = byScenario.get(key) ?? { count: 0, incurredLoss: 0, gain: 0, firstYear: thisYear };
    const a = incidentAmounts(i);
    s.count += 1;
    s.incurredLoss += a.incurredLoss;
    s.gain += a.gain;
    s.firstYear = Math.min(s.firstYear, new Date(i.dateIncurred).getUTCFullYear());
    byScenario.set(key, s);
  }
  for (const s of byScenario.values()) {
    s.annualIncidentLoss = s.incurredLoss / Math.max(1, thisYear - s.firstYear + 1);
  }
  return byScenario;
}

const NO_INCIDENTS = { count: 0, incurredLoss: 0, gain: 0, annualIncidentLoss: 0, firstYear: null };

function withResults(strategy, scenario, incidents = NO_INCIDENTS) {
  const pub = toPublicScenario(scenario);
  const results = evaluateScenario(strategy, pub);
  return {
    ...pub,
    ...results,
    incidents,
    recommendations: pub.recommendations.map((r) => ({
      ...r,
      ...evaluateRecommendation(strategy, results.expectedAnnualLoss, r),
    })),
  };
}

const canDelete = (user, scenario) =>
  hasRole(user.role, "admin") || (scenario?.createdBy && String(scenario.createdBy) === String(user._id));

/** Checks every key against the company's Strategy settings and every person against the company. */
async function validateRefs(input, strategy, companyId) {
  const has = (list, key) => list.some((x) => x.key === key);
  const fail = (msg) => {
    throw new HttpError(400, msg, "VALIDATION");
  };

  if (!has(strategy.exposures, input.exposure)) fail("Choose a risk exposure");
  if (!has(strategy.probabilities, input.probability)) fail("Choose a probability");
  if (!has(strategy.severities, input.severity)) fail("Choose a severity");
  if (input.controlQuality && !has(strategy.controlQualities, input.controlQuality)) fail("Choose a valid quality of control");
  for (const r of input.recommendations) {
    if (!has(strategy.probabilities, r.targetProbability)) fail(`“${r.name}”: choose a target probability`);
    if (!has(strategy.severities, r.targetSeverity)) fail(`“${r.name}”: choose a target severity`);
  }

  const people = new Set([input.owner, ...input.recommendations.map((r) => r.responsible)].filter(Boolean));
  if (people.size) {
    const found = await User.countDocuments({ _id: { $in: [...people] }, company: companyId, guest: { $ne: true } });
    if (found !== people.size) fail("Owners and responsible people must belong to the company");
  }
}

/** Turns validated input into document fields, keeping ids and completion dates of existing recommendations. */
function toFields(input, existing = []) {
  const byId = new Map(existing.map((r) => [String(r._id), r]));
  return {
    ...input,
    owner: input.owner ?? null,
    controlQuality: input.controlQuality || null,
    recommendations: input.recommendations.map(({ id, targetDate, ...r }) => {
      const before = id ? byId.get(id) : null;
      const completedAt = r.status === "completed" ? before?.completedAt ?? new Date() : null;
      return {
        ...(before ? { _id: before._id } : {}),
        ...r,
        responsible: r.responsible ?? null,
        targetDate: targetDate ? new Date(`${targetDate}T00:00:00Z`) : null,
        completedAt,
      };
    }),
  };
}

async function findScenario(req, companyId) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Risk scenario not found", "NOT_FOUND");
  const scenario = await RiskScenario.findOne({ _id: id, company: companyId });
  if (!scenario) throw new HttpError(404, "Risk scenario not found", "NOT_FOUND");
  return scenario;
}

/* ---------- handlers ---------- */

// GET /api/scenarios — everything the Assessment page needs in one call
export async function listScenarios(req, res) {
  const { companyId, strategy } = await context(req);
  const [scenarios, people, incidents, structure] = await Promise.all([
    RiskScenario.find({ company: companyId }).sort({ ref: -1 }).limit(MAX_SCENARIOS),
    companyPeople(companyId),
    incidentSummaries(companyId),
    loadStructure(companyId),
  ]);
  res.json({
    scenarios: scenarios.map((s) => ({
      ...withResults(strategy, s, incidents.get(String(s._id))),
      canDelete: Boolean(canDelete(req.user, s)),
    })),
    strategy,
    people,
    structure,
    canEdit: hasRole(req.user.role, "user"),
  });
}

// GET /api/scenarios/:id
export async function getScenario(req, res) {
  const { companyId, strategy } = await context(req);
  const scenario = await findScenario(req, companyId);
  const incidents = await incidentSummaries(companyId, [scenario._id]);
  res.json({
    scenario: { ...withResults(strategy, scenario, incidents.get(String(scenario._id))), canDelete: Boolean(canDelete(req.user, scenario)) },
  });
}

// POST /api/scenarios
export async function createScenario(req, res) {
  const input = scenarioSchema.parse(req.body ?? {});
  const { companyId, strategy } = await context(req);
  await validateRefs(input, strategy, companyId);
  input.locations = await checkLocations(input.locations, companyId);

  const scenario = await createNumbered(RiskScenario, {
    ...toFields(input),
    company: companyId,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await recordHistory(req, { companyId, type: "scenario", after: toPublicScenario(scenario) });
  res.status(201).json({ scenario: { ...withResults(strategy, scenario), canDelete: true } });
}

// PUT /api/scenarios/:id
export async function updateScenario(req, res) {
  const input = scenarioSchema.parse(req.body ?? {});
  const { companyId, strategy } = await context(req);
  const scenario = await findScenario(req, companyId);
  await validateRefs(input, strategy, companyId);
  input.locations = await checkLocations(input.locations, companyId);

  const before = toPublicScenario(scenario);
  scenario.set({ ...toFields(input, scenario.recommendations), updatedBy: req.user._id });
  await scenario.save();
  await recordHistory(req, { companyId, type: "scenario", before, after: toPublicScenario(scenario) });
  const incidents = await incidentSummaries(companyId, [scenario._id]);
  res.json({
    scenario: { ...withResults(strategy, scenario, incidents.get(String(scenario._id))), canDelete: Boolean(canDelete(req.user, scenario)) },
  });
}

// POST /api/scenarios/:id/duplicate
export async function duplicateScenario(req, res) {
  const { companyId, strategy } = await context(req);
  const source = await findScenario(req, companyId);
  const { _id, ref, createdAt, updatedAt, __v, recommendations, ...fields } = source.toObject();

  const copy = await createNumbered(RiskScenario, {
    ...fields,
    recommendations: recommendations.map(({ _id: rid, createdAt: c, updatedAt: u, ...r }) => r),
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await recordHistory(req, { companyId, type: "scenario", after: toPublicScenario(copy), note: `Copied from ${formatRef(ref)}` });
  res.status(201).json({ scenario: { ...withResults(strategy, copy), canDelete: true } });
}

// DELETE /api/scenarios/:id
export async function deleteScenario(req, res) {
  const companyId = await resolveCompanyId(req);
  const scenario = await findScenario(req, companyId);
  if (!canDelete(req.user, scenario)) {
    throw new HttpError(403, "Only admins or the person who created it can delete this scenario", "FORBIDDEN");
  }
  await scenario.deleteOne();
  // Incidents and business impact analyses stay, but no longer point at the deleted scenario;
  // correlations need both scenarios, so they go
  const [incidents, bias, correlations] = await Promise.all([
    Incident.updateMany({ company: companyId, scenario: scenario._id }, { $set: { scenario: null } }),
    BusinessImpact.updateMany({ company: companyId, scenario: scenario._id }, { $set: { scenario: null } }),
    ScenarioCorrelation.deleteMany({ company: companyId, $or: [{ scenarioA: scenario._id }, { scenarioB: scenario._id }] }),
  ]);
  const note = affected("Also unlinked or removed", [
    [incidents.modifiedCount, "incident", "incidents"],
    [bias.modifiedCount, "business impact analysis", "business impact analyses"],
    [correlations.deletedCount, "correlation", "correlations"],
  ]);
  await recordHistory(req, { companyId, type: "scenario", before: toPublicScenario(scenario), note });
  res.json({ ok: true });
}
