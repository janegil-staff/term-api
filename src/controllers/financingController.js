// src/controllers/financingController.js
import { z } from "zod";
import { resolveCompanyId } from "../lib/companyScope.js";
import { loadStructure } from "../lib/companyStructure.js";
import { recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { hasRole } from "../lib/roles.js";
import { loadStrategySettings } from "../lib/strategyStore.js";
import { FinancingSettings, defaultLossFactors, toPublicFinancing } from "../models/FinancingSettings.js";
import { Incident, toPublicIncident } from "../models/Incident.js";
import { RiskScenario, formatRef } from "../models/RiskScenario.js";
import { toPublicStrategy } from "../models/StrategySettings.js";
import { User } from "../models/User.js";

const deductiblesSchema = z.object({
  deductibles: z
    .array(z.coerce.number().min(0, "Deductibles can't be negative").max(1e13))
    .min(1, "Keep at least one deductible")
    .max(8, "At most 8 deductibles"),
});

const lossFactorsSchema = z.object({
  lossFactors: z
    .array(
      z.object({
        year: z.coerce.number().int().min(1900).max(2200),
        trendFactor: z.coerce.number().gt(0, "Trend factors must be above 0").max(100),
        weight: z.coerce.number().min(0).max(1),
        developmentFactors: z.record(z.string(), z.coerce.number().gt(0, "Development factors must be above 0").max(100)).default({}),
      })
    )
    .max(100, "At most 100 years"),
});

async function loadSettings(companyId) {
  return FinancingSettings.findOneAndUpdate(
    { company: companyId },
    { $setOnInsert: { company: companyId } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
}

/** Saves the changed fields and adds them to the history. */
async function save(req, settings, fields, { title, note }) {
  const before = toPublicFinancing(settings);
  settings.set({ ...fields, updatedBy: req.user._id });
  await settings.save();
  await recordHistory(req, { companyId: settings.company, type: "financing", title, note, before, after: toPublicFinancing(settings) });
}

function respond(req, res, settings) {
  res.json({ financing: toPublicFinancing(settings), canEdit: hasRole(req.user.role, "admin") });
}

// GET /api/financing — settings plus the claims and scenarios the page calculates from
export async function getFinancing(req, res) {
  const companyId = await resolveCompanyId(req);
  const [settings, strategy, claims, scenarios, users, structure] = await Promise.all([
    loadSettings(companyId),
    loadStrategySettings(companyId),
    Incident.find({ company: companyId, type: "claim" }).sort({ dateIncurred: 1 }),
    RiskScenario.find({ company: companyId }).sort({ ref: -1 }),
    User.find({ company: companyId, role: { $ne: "superadmin" }, guest: { $ne: true } }).select("name active").sort({ name: 1 }),
    loadStructure(companyId),
  ]);
  const pubStrategy = toPublicStrategy(strategy);
  res.json({
    financing: toPublicFinancing(settings),
    strategy: { exposures: pubStrategy.exposures.map(({ key, name }) => ({ key, name })), probabilities: pubStrategy.probabilities },
    claims: claims.map(toPublicIncident),
    scenarios: scenarios.map((s) => ({
      id: String(s._id),
      refLabel: formatRef(s.ref),
      description: s.description,
      exposure: s.exposure,
      owner: s.owner ? String(s.owner) : null,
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
    people: users.map((u) => ({ id: String(u._id), name: u.name, active: u.active })),
    structure,
    canEdit: hasRole(req.user.role, "admin"),
  });
}

// PUT /api/financing/deductibles
export async function updateDeductibles(req, res) {
  const { deductibles } = deductiblesSchema.parse(req.body ?? {});
  const unique = [...new Set(deductibles)].sort((a, b) => b - a);
  const settings = await loadSettings(await resolveCompanyId(req));
  await save(req, settings, { deductibles: unique }, { title: "Deductibles" });
  respond(req, res, settings);
}

// PUT /api/financing/loss-factors
export async function updateLossFactors(req, res) {
  const { lossFactors } = lossFactorsSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);

  const years = lossFactors.map((f) => f.year);
  if (new Set(years).size !== years.length) throw new HttpError(400, "Each year can only appear once", "VALIDATION");

  const exposureKeys = new Set(toPublicStrategy(await loadStrategySettings(companyId)).exposures.map((e) => e.key));
  for (const f of lossFactors) {
    const unknown = Object.keys(f.developmentFactors).find((k) => !exposureKeys.has(k));
    if (unknown) throw new HttpError(400, `Unknown risk exposure in ${f.year}`, "VALIDATION");
    // Factors of exactly 1.0 are the default, so they aren't stored
    f.developmentFactors = Object.fromEntries(Object.entries(f.developmentFactors).filter(([, v]) => v !== 1));
  }

  const settings = await loadSettings(companyId);
  await save(req, settings, { lossFactors: lossFactors.sort((a, b) => a.year - b.year) }, { title: "Loss factors" });
  respond(req, res, settings);
}

// POST /api/financing/loss-factors/reset
export async function resetLossFactors(req, res) {
  const settings = await loadSettings(await resolveCompanyId(req));
  await save(req, settings, { lossFactors: defaultLossFactors() }, { title: "Loss factors", note: "Reset to the defaults" });
  respond(req, res, settings);
}
