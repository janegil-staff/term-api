// src/controllers/analyticsController.js
import mongoose from "mongoose";
import { z } from "zod";
import { resolveCompanyId } from "../lib/companyScope.js";
import { checkLocations, loadStructure } from "../lib/companyStructure.js";
import { recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { hasRole } from "../lib/roles.js";
import { createNumbered } from "../lib/sequence.js";
import { loadStrategySettings } from "../lib/strategyStore.js";
import { BusinessImpact, toPublicBia } from "../models/BusinessImpact.js";
import { RiskScenario, formatRef, toPublicScenario } from "../models/RiskScenario.js";
import { ScenarioCorrelation, toPublicCorrelation } from "../models/ScenarioCorrelation.js";
import { toPublicStrategy } from "../models/StrategySettings.js";
import { User } from "../models/User.js";

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");

const biaSchema = z.object({
  owner: objectId.nullable().optional(),
  exposure: z.string(),
  locations: z.array(objectId).max(500).default([]),
  description: z.string().trim().max(5000).default(""),
  monthlyGrossProfit: z.coerce.number().min(0, "Can't be negative").max(1e13).default(0),
  factors: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Give each factor a name").max(200),
        beginMonth: z.coerce.number().int().min(0).max(36),
        endMonth: z.coerce.number().int().min(0).max(36),
        reducedLevel: z.coerce.number().min(0).max(100),
        extraCost: z.coerce.number().min(0).max(1e13).default(0),
      })
    )
    .max(50, "At most 50 factors")
    .default([]),
});

const correlationSchema = z.object({
  name: z.string().trim().min(1, "Give the correlation a name").max(200),
  scenarioA: objectId,
  scenarioB: objectId,
  aToB: z.coerce.number().min(0, "Use 0–100%").max(1, "Use 0–100%"),
  bToA: z.coerce.number().min(0, "Use 0–100%").max(1, "Use 0–100%"),
  description: z.string().trim().max(5000).default(""),
});

const fail = (msg, status = 400, code = "VALIDATION") => {
  throw new HttpError(status, msg, code);
};
const canDelete = (user, doc) => hasRole(user.role, "admin") || (doc?.createdBy && String(doc.createdBy) === String(user._id));

async function findIn(Model, req, companyId, label) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) fail(`${label} not found`, 404, "NOT_FOUND");
  const doc = await Model.findOne({ _id: id, company: companyId });
  if (!doc) fail(`${label} not found`, 404, "NOT_FOUND");
  return doc;
}

/* ---------- overview ---------- */

// GET /api/analytics — business impact analyses, correlations and the scenario data the simulation uses
export async function getAnalytics(req, res) {
  const companyId = await resolveCompanyId(req);
  const [strategy, bias, correlations, scenarios, users, structure] = await Promise.all([
    loadStrategySettings(companyId),
    BusinessImpact.find({ company: companyId }).sort({ ref: -1 }),
    ScenarioCorrelation.find({ company: companyId }).sort({ name: 1 }),
    RiskScenario.find({ company: companyId }).sort({ ref: -1 }),
    User.find({ company: companyId, role: { $ne: "superadmin" }, guest: { $ne: true } }).select("name active").sort({ name: 1 }),
    loadStructure(companyId),
  ]);
  const pub = toPublicStrategy(strategy);
  res.json({
    bias: bias.map((b) => ({ ...toPublicBia(b, structure.locations), canDelete: Boolean(canDelete(req.user, b)) })),
    correlations: correlations.map((c) => ({ ...toPublicCorrelation(c), canDelete: Boolean(canDelete(req.user, c)) })),
    scenarios: scenarios.map((s) => ({
      id: String(s._id),
      refLabel: formatRef(s.ref),
      description: s.description,
      exposure: s.exposure,
      locations: (s.locations ?? []).map(String),
      lossEstimate: s.lossEstimate,
      netIncomeLoss: s.netIncomeLoss,
      probability: s.probability,
      multiplier: s.multiplier,
      recommendations: s.recommendations.map((r) => ({
        status: r.status,
        targetLoss: r.targetLoss,
        targetNetIncomeLoss: r.targetNetIncomeLoss,
        targetProbability: r.targetProbability,
        targetMultiplier: r.targetMultiplier,
      })),
    })),
    strategy: { exposures: pub.exposures.map(({ key, name }) => ({ key, name })), probabilities: pub.probabilities, severities: pub.severities },
    people: users.map((u) => ({ id: String(u._id), name: u.name, active: u.active })),
    structure,
    canEdit: hasRole(req.user.role, "user"),
  });
}

/* ---------- business impact analysis ---------- */

async function biaFields(input, companyId) {
  const strategy = toPublicStrategy(await loadStrategySettings(companyId));
  if (!strategy.exposures.some((e) => e.key === input.exposure)) fail("Choose a risk exposure");
  if (input.factors.some((f) => f.endMonth <= f.beginMonth)) fail("Each factor must end after it begins");
  if (input.owner && !(await User.countDocuments({ _id: input.owner, company: companyId, guest: { $ne: true } }))) fail("The owner must belong to the company");
  return { ...input, owner: input.owner ?? null, locations: await checkLocations(input.locations, companyId) };
}

const recordBia = (req, companyId, before, doc) => recordHistory(req, { companyId, type: "bia", before, after: doc && toPublicBia(doc) });

async function sendBia(req, res, doc, status = 200) {
  const { locations } = await loadStructure(doc.company);
  res.status(status).json({ bia: { ...toPublicBia(doc, locations), canDelete: Boolean(canDelete(req.user, doc)) } });
}

// POST /api/analytics/bia
export async function createBia(req, res) {
  const input = biaSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const bia = await createNumbered(BusinessImpact, {
    ...(await biaFields(input, companyId)),
    company: companyId,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await recordBia(req, companyId, null, bia);
  await sendBia(req, res, bia, 201);
}

// PUT /api/analytics/bia/:id
export async function updateBia(req, res) {
  const input = biaSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const bia = await findIn(BusinessImpact, req, companyId, "Business impact analysis");
  const before = toPublicBia(bia);
  bia.set({ ...(await biaFields(input, companyId)), updatedBy: req.user._id });
  await bia.save();
  await recordBia(req, companyId, before, bia);
  await sendBia(req, res, bia);
}

// DELETE /api/analytics/bia/:id
export async function deleteBia(req, res) {
  const companyId = await resolveCompanyId(req);
  const bia = await findIn(BusinessImpact, req, companyId, "Business impact analysis");
  if (!canDelete(req.user, bia)) fail("Only admins or the person who created it can delete this analysis", 403, "FORBIDDEN");
  await bia.deleteOne();
  await recordBia(req, companyId, toPublicBia(bia), null);
  res.json({ ok: true });
}

// POST /api/analytics/bia/:id/scenario — "Save and create risk scenario" in the old app
export async function createScenarioFromBia(req, res) {
  const companyId = await resolveCompanyId(req);
  const bia = await findIn(BusinessImpact, req, companyId, "Business impact analysis");
  if (bia.scenario && (await RiskScenario.exists({ _id: bia.scenario, company: companyId }))) {
    fail("This analysis already has a risk scenario", 409, "CONFLICT");
  }
  const strategy = toPublicStrategy(await loadStrategySettings(companyId));
  const { locations } = await loadStructure(companyId);
  const results = toPublicBia(bia, locations);
  const scenario = await createNumbered(RiskScenario, {
    company: companyId,
    owner: bia.owner,
    exposure: bia.exposure,
    locations: bia.locations,
    description: bia.description || `Business interruption (${results.refLabel})`,
    impact: `From ${results.refLabel}: ${results.periodMonths} months of business interruption.`,
    netIncomeLoss: Math.round(results.biLoss),
    probability: strategy.probabilities.at(-1)?.key, // least likely until someone rates it
    severity: strategy.severities.at(-1)?.key,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await recordHistory(req, { companyId, type: "scenario", after: toPublicScenario(scenario), note: `Created from ${results.refLabel}` });
  const before = toPublicBia(bia);
  bia.scenario = scenario._id;
  bia.updatedBy = req.user._id;
  await bia.save();
  await recordBia(req, companyId, before, bia);
  res.status(201).json({
    bia: { ...toPublicBia(bia, locations), canDelete: Boolean(canDelete(req.user, bia)) },
    scenario: { id: String(scenario._id), refLabel: formatRef(scenario.ref) },
  });
}

/* ---------- correlations ---------- */

async function correlationFields(input, companyId) {
  if (input.scenarioA === input.scenarioB) fail("Pick two different risk scenarios");
  const found = await Promise.all([input.scenarioA, input.scenarioB].map((id) => RiskScenario.exists({ _id: id, company: companyId })));
  if (found.some((x) => !x)) fail("Both risk scenarios must belong to the company");
  return input;
}

const sendCorrelation = (req, res, doc, status = 200) =>
  res.status(status).json({ correlation: { ...toPublicCorrelation(doc), canDelete: Boolean(canDelete(req.user, doc)) } });

// POST /api/analytics/correlations
export async function createCorrelation(req, res) {
  const input = correlationSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const doc = await ScenarioCorrelation.create({ ...(await correlationFields(input, companyId)), company: companyId, createdBy: req.user._id });
  await recordHistory(req, { companyId, type: "correlation", after: toPublicCorrelation(doc) });
  sendCorrelation(req, res, doc, 201);
}

// PUT /api/analytics/correlations/:id
export async function updateCorrelation(req, res) {
  const input = correlationSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const doc = await findIn(ScenarioCorrelation, req, companyId, "Correlation");
  const before = toPublicCorrelation(doc);
  doc.set(await correlationFields(input, companyId));
  await doc.save();
  await recordHistory(req, { companyId, type: "correlation", before, after: toPublicCorrelation(doc) });
  sendCorrelation(req, res, doc);
}

// DELETE /api/analytics/correlations/:id
export async function deleteCorrelation(req, res) {
  const companyId = await resolveCompanyId(req);
  const doc = await findIn(ScenarioCorrelation, req, companyId, "Correlation");
  if (!canDelete(req.user, doc)) fail("Only admins or the person who created it can delete this correlation", 403, "FORBIDDEN");
  await doc.deleteOne();
  await recordHistory(req, { companyId, type: "correlation", before: toPublicCorrelation(doc) });
  res.json({ ok: true });
}
