// src/controllers/strategyController.js
import { z } from "zod";
import { resolveCompanyId } from "../lib/companyScope.js";
import { recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { hasRole } from "../lib/roles.js";
import { strategyDefaults } from "../lib/strategyDefaults.js";
import { loadStrategySettings as loadSettings } from "../lib/strategyStore.js";
import { BusinessImpact } from "../models/BusinessImpact.js";
import { FinancingSettings } from "../models/FinancingSettings.js";
import { Incident } from "../models/Incident.js";
import { RiskScenario } from "../models/RiskScenario.js";
import { toPublicStrategy } from "../models/StrategySettings.js";

const label = z.string().trim().min(1, "Name can't be empty").max(60);
const text = (max) => z.string().trim().max(max);

const axisKey = z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, "Invalid key");

const matrixSchema = z.object({
  matrix: z.array(z.array(z.string())),
  toleranceLevel: z.string(),
  probabilities: z
    .array(
      z.object({
        key: axisKey,
        label,
        description: text(500).optional(),
        perYear: z.coerce.number().min(0, "Annual frequency can't be negative").max(100000).optional(),
        frequencyLabel: text(60).optional(),
      })
    )
    .optional(),
  severities: z.array(z.object({ key: axisKey, label, description: text(500).optional() })).optional(),
});

// How many rows (probabilities) and columns (severities) the matrix may have
const AXIS_MIN = 2;
const AXIS_MAX = 10;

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

const newExposureSchema = z.object({
  name: z.string().trim().min(1, "Name can't be empty").max(120),
  definitions: z.array(text(1000)).default([]),
});

const controlsSchema = z.object({
  controlQualities: z.array(z.object({ key: z.string(), label, description: text(1000) })),
});

const SECTIONS = ["matrix", "riskLevels", "exposures", "controlQualities"];

function respond(req, res, settings) {
  res.json({ strategy: toPublicStrategy(settings), canEdit: hasRole(req.user.role, "admin") });
}

/** The edited list must contain exactly the same keys, in the same order, as the stored one. */
function assertSameKeys(stored, incoming, what) {
  const a = stored.map((x) => x.key).join("|");
  const b = incoming.map((x) => x.key).join("|");
  if (a !== b) throw new HttpError(400, `The ${what} list doesn't match. Reload the page and try again.`, "STALE");
}

const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/** A stable key from the name, e.g. "Cyber exposure" → "cyber", unique within the list. */
function exposureKey(name, taken) {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\bexposure\b/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "exposure";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  return key;
}

/** Rows/columns that are being removed must not be used by a scenario or a recommendation. */
async function assertAxisFree(companyId, stored, incoming, axis) {
  const keep = new Set(incoming.map((x) => x.key));
  const removed = stored.filter((x) => !keep.has(x.key));
  if (!removed.length) return;
  const keys = removed.map((x) => x.key);
  const [field, target] = axis === "probabilities" ? ["probability", "targetProbability"] : ["severity", "targetSeverity"];
  const used = await RiskScenario.find(
    { company: companyId, $or: [{ [field]: { $in: keys } }, { [`recommendations.${target}`]: { $in: keys } }] },
    { [field]: 1, recommendations: 1 }
  ).lean();
  if (!used.length) return;
  const inUse = removed.filter((x) => used.some((s) => s[field] === x.key || s.recommendations?.some((r) => r[target] === x.key)));
  const names = inUse.map((x) => `“${x.label}”`).join(", ");
  throw new HttpError(
    409,
    `${names} ${inUse.length === 1 ? "is" : "are"} used by ${used.length} risk scenario${used.length === 1 ? "" : "s"}. Move them to another ${field} first.`,
    "IN_USE"
  );
}

/** Keeps each exposure's severity definitions lined up with the (possibly changed) severity columns. */
function remapDefinitions(exposures, oldSeverities, newSeverities) {
  const oldIndex = new Map(oldSeverities.map((s, i) => [s.key, i]));
  return exposures.map((e) => {
    const obj = typeof e.toObject === "function" ? e.toObject() : e;
    return { ...obj, definitions: newSeverities.map((s) => (oldIndex.has(s.key) ? obj.definitions[oldIndex.get(s.key)] ?? "" : "")) };
  });
}

function checkAxis(list, what) {
  if (list.length < AXIS_MIN || list.length > AXIS_MAX) {
    throw new HttpError(400, `The matrix needs ${AXIS_MIN}–${AXIS_MAX} ${what}`, "VALIDATION");
  }
  if (new Set(list.map((x) => x.key)).size !== list.length) {
    throw new HttpError(400, `Two ${what} have the same key. Reload the page and try again.`, "VALIDATION");
  }
}

const SECTION_TITLES = { matrix: "Risk matrix", riskLevels: "Risk levels", exposures: "Risk exposures", controlQualities: "Control quality" };

/** Saves and adds the difference from `before` (toPublicStrategy, taken before the change) to the history. */
async function save(req, settings, before, section, note) {
  settings.updatedBy = req.user._id;
  await settings.save();
  await recordHistory(req, { companyId: settings.company, type: "strategy", title: SECTION_TITLES[section], note, before, after: toPublicStrategy(settings) });
  return settings;
}

// GET /api/strategy
export async function getStrategy(req, res) {
  const settings = await loadSettings(await resolveCompanyId(req));
  respond(req, res, settings);
}

// PUT /api/strategy/matrix
// Rows (probabilities) and columns (severities) may be added, removed or reordered.
export async function updateMatrix(req, res) {
  const input = matrixSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const settings = await loadSettings(companyId);
  const before = toPublicStrategy(settings);
  const levelKeys = new Set(settings.riskLevels.map((l) => l.key));

  const oldProbabilities = settings.probabilities.map((p) => p.toObject());
  const oldSeverities = settings.severities.map((x) => x.toObject());
  const probabilities = input.probabilities ?? oldProbabilities;
  const severities = input.severities ?? oldSeverities;
  checkAxis(probabilities, "probabilities (rows)");
  checkAxis(severities, "severities (columns)");

  const rows = probabilities.length;
  const cols = severities.length;
  if (input.matrix.length !== rows || input.matrix.some((r) => r.length !== cols)) {
    throw new HttpError(400, `The matrix must be ${rows} × ${cols}`, "VALIDATION");
  }
  if (input.matrix.flat().some((k) => !levelKeys.has(k))) {
    throw new HttpError(400, "Every cell needs a valid risk level", "VALIDATION");
  }
  if (!levelKeys.has(input.toleranceLevel)) {
    throw new HttpError(400, "Choose a valid risk tolerance limit", "VALIDATION");
  }

  await assertAxisFree(companyId, oldProbabilities, probabilities, "probabilities");
  await assertAxisFree(companyId, oldSeverities, severities, "severities");

  const oldP = new Map(oldProbabilities.map((p) => [p.key, p]));
  settings.probabilities = probabilities.map((p) => {
    const merged = { ...(oldP.get(p.key) ?? {}), ...p };
    if (merged.perYear == null) throw new HttpError(400, `Give “${p.label}” an annual frequency`, "VALIDATION");
    return merged;
  });
  const oldS = new Map(oldSeverities.map((x) => [x.key, x]));
  settings.severities = severities.map((x) => ({ ...(oldS.get(x.key) ?? {}), ...x }));
  settings.exposures = remapDefinitions(settings.exposures, oldSeverities, settings.severities);
  settings.matrix = input.matrix;
  settings.toleranceLevel = input.toleranceLevel;

  respond(req, res, await save(req, settings, before, "matrix"));
}

// PUT /api/strategy/risk-levels
export async function updateRiskLevels(req, res) {
  const { riskLevels } = riskLevelsSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  const before = toPublicStrategy(settings);
  assertSameKeys(settings.riskLevels, riskLevels, "risk level");
  settings.riskLevels = riskLevels;
  respond(req, res, await save(req, settings, before, "riskLevels"));
}

// PUT /api/strategy/exposures
export async function updateExposures(req, res) {
  const { exposures } = exposuresSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  const before = toPublicStrategy(settings);
  assertSameKeys(settings.exposures, exposures, "risk exposure");
  const cols = settings.severities.length;
  if (exposures.some((e) => e.definitions.length !== cols)) {
    throw new HttpError(400, `Each exposure needs ${cols} severity definitions`, "VALIDATION");
  }
  settings.exposures = exposures;
  respond(req, res, await save(req, settings, before, "exposures"));
}

// POST /api/strategy/exposures  { name, definitions? }
export async function addExposure(req, res) {
  const input = newExposureSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  const before = toPublicStrategy(settings);
  const cols = settings.severities.length;
  if (input.definitions.length > cols) {
    throw new HttpError(400, `An exposure has ${cols} severity definitions`, "VALIDATION");
  }
  if (settings.exposures.some((e) => e.name.toLowerCase() === input.name.toLowerCase())) {
    throw new HttpError(409, `“${input.name}” already exists`, "DUPLICATE");
  }
  const key = exposureKey(input.name, new Set(settings.exposures.map((e) => e.key)));
  const definitions = Array.from({ length: cols }, (_, i) => input.definitions[i] ?? "");
  settings.exposures = [...settings.exposures.map((e) => e.toObject()), { key, name: input.name, definitions }].sort(byName);
  res.status(201);
  respond(req, res, await save(req, settings, before, "exposures"));
}

// DELETE /api/strategy/exposures/:key — only when nothing uses it
export async function deleteExposure(req, res) {
  const companyId = await resolveCompanyId(req);
  const settings = await loadSettings(companyId);
  const before = toPublicStrategy(settings);
  const { key } = req.params;
  const exposure = settings.exposures.find((e) => e.key === key);
  if (!exposure) throw new HttpError(404, "That risk exposure no longer exists. Reload the page.", "NOT_FOUND");
  if (settings.exposures.length === 1) throw new HttpError(400, "Keep at least one risk exposure", "VALIDATION");

  const q = { company: companyId, exposure: key };
  const [scenarios, incidents, impacts] = await Promise.all([
    RiskScenario.countDocuments(q),
    Incident.countDocuments(q),
    BusinessImpact.countDocuments(q),
  ]);
  const uses = [
    [scenarios, "risk scenario", "risk scenarios"],
    [incidents, "incident", "incidents"],
    [impacts, "business impact analysis", "business impact analyses"],
  ]
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  if (uses.length) {
    throw new HttpError(409, `“${exposure.name}” is used by ${uses.join(", ")}. Move them to another exposure first.`, "IN_USE");
  }

  settings.exposures = settings.exposures.filter((e) => e.key !== key);
  await save(req, settings, before, "exposures");
  // Drop its loss development factors so Financing doesn't keep an unknown key
  await FinancingSettings.updateOne({ company: companyId }, { $unset: { [`lossFactors.$[].developmentFactors.${key}`]: "" } });
  respond(req, res, settings);
}

// PUT /api/strategy/control-qualities
export async function updateControlQualities(req, res) {
  const { controlQualities } = controlsSchema.parse(req.body ?? {});
  const settings = await loadSettings(await resolveCompanyId(req));
  const before = toPublicStrategy(settings);
  assertSameKeys(settings.controlQualities, controlQualities, "control quality");
  settings.controlQualities = controlQualities;
  respond(req, res, await save(req, settings, before, "controlQualities"));
}

// POST /api/strategy/reset  { section }
export async function resetSection(req, res) {
  const { section } = z.object({ section: z.enum(SECTIONS) }).parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const settings = await loadSettings(companyId);
  const before = toPublicStrategy(settings);
  const defaults = strategyDefaults();

  if (section === "matrix") {
    const oldSeverities = settings.severities.map((x) => x.toObject());
    await assertAxisFree(companyId, settings.probabilities, defaults.probabilities, "probabilities");
    await assertAxisFree(companyId, oldSeverities, defaults.severities, "severities");
    settings.exposures = remapDefinitions(settings.exposures, oldSeverities, defaults.severities);
    Object.assign(settings, {
      matrix: defaults.matrix,
      toleranceLevel: defaults.toleranceLevel,
      probabilities: defaults.probabilities,
      severities: defaults.severities,
    });
  } else if (section === "exposures") {
    // Restore the default exposures' names and definitions; keep exposures the company added itself
    const defaultKeys = new Set(defaults.exposures.map((e) => e.key));
    const added = settings.exposures.filter((e) => !defaultKeys.has(e.key)).map((e) => e.toObject());
    settings.exposures = [...defaults.exposures, ...added].sort(byName);
  } else {
    settings[section] = defaults[section];
  }
  respond(req, res, await save(req, settings, before, section, "Reset to the defaults"));
}
