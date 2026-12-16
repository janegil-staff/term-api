// src/controllers/scenarioController.js
import mongoose from "mongoose";
import { z } from "zod";
import { POTENTIAL_EFFECTS, RECOMMENDATION_STATUSES, RISK_TREATMENTS, keysOf } from "../lib/assessmentOptions.js";
import { resolveCompanyId } from "../lib/companyScope.js";
import { HttpError } from "../lib/HttpError.js";
import { evaluateRecommendation, evaluateScenario } from "../lib/riskMath.js";
import { hasRole } from "../lib/roles.js";
import { loadStrategySettings } from "../lib/strategyStore.js";
import { RiskScenario, toPublicScenario } from "../models/RiskScenario.js";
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
  const users = await User.find({ company: companyId, role: { $ne: "superadmin" } })
    .select("name active")
    .sort({ name: 1 });
  return users.map((u) => ({ id: String(u._id), name: u.name, active: u.active }));
}

function withResults(strategy, scenario) {
  const pub = toPublicScenario(scenario);
  const results = evaluateScenario(strategy, pub);
  return {
    ...pub,
    ...results,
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
    const found = await User.countDocuments({ _id: { $in: [...people] }, company: companyId });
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

/** Creates with the next running number, retrying if two people save at the same moment. */
async function createWithRef(fields) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const last = await RiskScenario.findOne({ company: fields.company }).sort({ ref: -1 }).select("ref");
    try {
      return await RiskScenario.create({ ...fields, ref: (last?.ref ?? 0) + 1 });
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
  throw new HttpError(409, "Couldn't number the scenario. Please try again.", "CONFLICT");
}

/* ---------- handlers ---------- */

// GET /api/scenarios — everything the Assessment page needs in one call
export async function listScenarios(req, res) {
  const { companyId, strategy } = await context(req);
  const [scenarios, people] = await Promise.all([
    RiskScenario.find({ company: companyId }).sort({ ref: -1 }).limit(MAX_SCENARIOS),
    companyPeople(companyId),
  ]);
  res.json({
    scenarios: scenarios.map((s) => ({ ...withResults(strategy, s), canDelete: Boolean(canDelete(req.user, s)) })),
    strategy,
    people,
    canEdit: hasRole(req.user.role, "user"),
  });
}

// GET /api/scenarios/:id
export async function getScenario(req, res) {
  const { companyId, strategy } = await context(req);
  const scenario = await findScenario(req, companyId);
  res.json({ scenario: { ...withResults(strategy, scenario), canDelete: Boolean(canDelete(req.user, scenario)) } });
}

// POST /api/scenarios
export async function createScenario(req, res) {
  const input = scenarioSchema.parse(req.body ?? {});
  const { companyId, strategy } = await context(req);
  await validateRefs(input, strategy, companyId);

  const scenario = await createWithRef({
    ...toFields(input),
    company: companyId,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  res.status(201).json({ scenario: { ...withResults(strategy, scenario), canDelete: true } });
}

// PUT /api/scenarios/:id
export async function updateScenario(req, res) {
  const input = scenarioSchema.parse(req.body ?? {});
  const { companyId, strategy } = await context(req);
  const scenario = await findScenario(req, companyId);
  await validateRefs(input, strategy, companyId);

  scenario.set({ ...toFields(input, scenario.recommendations), updatedBy: req.user._id });
  await scenario.save();
  res.json({ scenario: { ...withResults(strategy, scenario), canDelete: Boolean(canDelete(req.user, scenario)) } });
}

// POST /api/scenarios/:id/duplicate
export async function duplicateScenario(req, res) {
  const { companyId, strategy } = await context(req);
  const source = await findScenario(req, companyId);
  const { _id, ref, createdAt, updatedAt, __v, recommendations, ...fields } = source.toObject();

  const copy = await createWithRef({
    ...fields,
    recommendations: recommendations.map(({ _id: rid, createdAt: c, updatedAt: u, ...r }) => r),
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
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
  res.json({ ok: true });
}
