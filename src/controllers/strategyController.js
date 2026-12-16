// src/controllers/strategyController.js
import mongoose from "mongoose";
import { z } from "zod";
import { HttpError } from "../lib/HttpError.js";
import { hasRole } from "../lib/roles.js";
import { strategyDefaults } from "../lib/strategyDefaults.js";
import { companyIdOf } from "../middleware/auth.js";
import { Company } from "../models/Company.js";
import { StrategySettings, toPublicStrategy } from "../models/StrategySettings.js";

const label = z.string().trim().min(1, "Name can't be empty").max(60);
const text = (max) => z.string().trim().max(max);

const matrixSchema = z.object({
  matrix: z.array(z.array(z.string())),
  toleranceLevel: z.string(),
  probabilities: z.array(z.object({ key: z.string(), label, description: text(500).optional() })).optional(),
  severities: z.array(z.object({ key: z.string(), label, description: text(500).optional() })).optional(),
});

const riskLevelsSchema = z.object({
  riskLevels: z.array(
    z.object({
      key: z.string(),
      label,
      color: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a colour"),
      description: text(1000),
    })
  ),
});

const exposuresSchema = z.object({
  exposures: z.array(
    z.object({
      key: z.string(),
      name: z.string().trim().min(1, "Name can't be empty").max(120),
      definitions: z.array(text(1000)),
    })
  ),
});

const controlsSchema = z.object({
  controlQualities: z.array(z.object({ key: z.string(), label, description: text(1000) })),
});

const SECTIONS = ["matrix", "riskLevels", "exposures", "controlQualities"];

/** Superadmins pick a company with ?company=<id>; everyone else gets their own company. */
async function resolveCompanyId(req) {
  if (req.user.role !== "superadmin") return companyIdOf(req.user);

  const id = req.query.company;
  if (!id) throw new HttpError(400, "Choose a company first", "COMPANY_REQUIRED");
  if (!mongoose.isValidObjectId(id) || !(await Company.exists({ _id: id }))) {
    throw new HttpError(404, "Company not found", "NOT_FOUND");
  }
  return String(id);
}

/** Loads the company's settings, creating them from the TERM defaults the first time. */
async function loadSettings(companyId) {
  return StrategySettings.findOneAndUpdate(
    { company: companyId },
    { $setOnInsert: strategyDefaults() },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
}

function respond(req, res, settings) {
  res.json({ strategy: toPublicStrategy(settings), canEdit: hasRole(req.user.role, "admin") });
}

/** The edited list must contain exactly the same keys, in the same order, as the stored one. */
function assertSameKeys(stored, incoming, what) {
  const a = stored.map((x) => x.key).join("|");
  const b = incoming.map((x) => x.key).join("|");
  if (a !== b) throw new HttpError(400, `The ${what} list doesn't match. Reload the page and try again.`, "STALE");
}

async function save(req, settings) {
  settings.updatedBy = req.user._id;
  await settings.save();
  return settings;
}

// GET /api/strategy
export async function getStrategy(req, res) {
  const settings = await loadSettings(await resolveCompanyId(req));
  respond(req, res, settings);
}

// PUT /api/strategy/matrix
export async function updateMatrix(req, res) {
  const input = matrixSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  const levelKeys = new Set(settings.riskLevels.map((l) => l.key));

  const rows = settings.probabilities.length;
  const cols = settings.severities.length;
  if (input.matrix.length !== rows || input.matrix.some((r) => r.length !== cols)) {
    throw new HttpError(400, `The matrix must be ${rows} × ${cols}`, "VALIDATION");
  }
  if (input.matrix.flat().some((k) => !levelKeys.has(k))) {
    throw new HttpError(400, "Every cell needs a valid risk level", "VALIDATION");
  }
  if (!levelKeys.has(input.toleranceLevel)) {
    throw new HttpError(400, "Choose a valid risk tolerance limit", "VALIDATION");
  }

  if (input.probabilities) {
    assertSameKeys(settings.probabilities, input.probabilities, "probability");
    settings.probabilities = input.probabilities.map((p, i) => ({ ...settings.probabilities[i].toObject(), ...p }));
  }
  if (input.severities) {
    assertSameKeys(settings.severities, input.severities, "severity");
    settings.severities = input.severities.map((s, i) => ({ ...settings.severities[i].toObject(), ...s }));
  }
  settings.matrix = input.matrix;
  settings.toleranceLevel = input.toleranceLevel;

  respond(req, res, await save(req, settings));
}

// PUT /api/strategy/risk-levels
export async function updateRiskLevels(req, res) {
  const { riskLevels } = riskLevelsSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  assertSameKeys(settings.riskLevels, riskLevels, "risk level");
  settings.riskLevels = riskLevels;
  respond(req, res, await save(req, settings));
}

// PUT /api/strategy/exposures
export async function updateExposures(req, res) {
  const { exposures } = exposuresSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  assertSameKeys(settings.exposures, exposures, "risk exposure");
  const cols = settings.severities.length;
  if (exposures.some((e) => e.definitions.length !== cols)) {
    throw new HttpError(400, `Each exposure needs ${cols} severity definitions`, "VALIDATION");
  }
  settings.exposures = exposures;
  respond(req, res, await save(req, settings));
}

// PUT /api/strategy/control-qualities
export async function updateControlQualities(req, res) {
  const { controlQualities } = controlsSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  assertSameKeys(settings.controlQualities, controlQualities, "control quality");
  settings.controlQualities = controlQualities;
  respond(req, res, await save(req, settings));
}

// POST /api/strategy/reset  { section }
export async function resetSection(req, res) {
  const { section } = z.object({ section: z.enum(SECTIONS) }).parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  const defaults = strategyDefaults();

  if (section === "matrix") {
    Object.assign(settings, {
      matrix: defaults.matrix,
      toleranceLevel: defaults.toleranceLevel,
      probabilities: defaults.probabilities,
      severities: defaults.severities,
    });
  } else {
    settings[section] = defaults[section];
  }
  respond(req, res, await save(req, settings));
}
