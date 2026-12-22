// src/controllers/companySetupController.js
// The Company module: currency and the company's structure (locations, business units, geo zones, projects, insurers).
import mongoose from "mongoose";
import { z } from "zod";
import { resolveCompanyId } from "../lib/companyScope.js";
import { checkLocations, loadStructure } from "../lib/companyStructure.js";
import { COUNTRY_CODES } from "../lib/countries.js";
import { affected, recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { hasRole } from "../lib/roles.js";
import { BusinessImpact } from "../models/BusinessImpact.js";
import { Company } from "../models/Company.js";
import { BusinessUnit, Location, Project, STRUCTURE_MODELS, toPublic } from "../models/CompanyStructure.js";
import { FinancingSettings } from "../models/FinancingSettings.js";
import { Incident } from "../models/Incident.js";
import { RiskScenario } from "../models/RiskScenario.js";

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");
const name = z.string().trim().min(1, "Name is required").max(200);
const description = z.string().trim().max(2000).default("");
const money = z.coerce.number().min(0, "Can't be negative").max(1e15).default(0);

const SCHEMAS = {
  locations: z.object({
    name,
    country: z.string().length(2).nullable().optional(),
    businessUnit: objectId.nullable().optional(),
    annualRevenue: money,
    grossProfit: money,
    sicCodes: z
      .array(z.object({ code: z.string().trim().min(1).max(10), description: z.string().trim().max(200).default("") }))
      .max(20)
      .default([]),
  }),
  businessUnits: z.object({ name, description }),
  geoZones: z.object({ name, countries: z.array(z.string().length(2)).max(300).default([]) }),
  projects: z.object({ name, description, locations: z.array(objectId).max(500).default([]) }),
  insurers: z.object({ name, description }),
};

const LABELS = { locations: "Location", businessUnits: "Business unit", geoZones: "Geo zone", projects: "Project", insurers: "Insurer" };

function kindOf(req) {
  const { kind } = req.params;
  if (!SCHEMAS[kind]) throw new HttpError(404, "Not found", "NOT_FOUND");
  return kind;
}

/** Checks country codes and links to other structure items. */
async function checkFields(kind, input, companyId) {
  if (kind === "locations") {
    if (input.country && !COUNTRY_CODES.has(input.country)) throw new HttpError(400, "Choose a valid country", "VALIDATION");
    if (input.businessUnit && !(await BusinessUnit.exists({ _id: input.businessUnit, company: companyId }))) {
      throw new HttpError(400, "That business unit wasn't found", "VALIDATION");
    }
    return { ...input, country: input.country ?? null, businessUnit: input.businessUnit ?? null };
  }
  if (kind === "geoZones") {
    const unknown = input.countries.find((c) => !COUNTRY_CODES.has(c));
    if (unknown) throw new HttpError(400, `Unknown country code ${unknown}`, "VALIDATION");
    return { ...input, countries: [...new Set(input.countries)].sort() };
  }
  if (kind === "projects") return { ...input, locations: await checkLocations(input.locations, companyId) };
  return input;
}

// GET /api/company — currency, history and the full structure
export async function getCompanySetup(req, res) {
  const companyId = await resolveCompanyId(req);
  const [company, structure] = await Promise.all([Company.findById(companyId), loadStructure(companyId)]);
  if (!company) throw new HttpError(404, "Company not found", "NOT_FOUND");
  res.json({
    company: {
      id: String(company._id),
      name: company.name,
      currency: company.currency ?? "NOK",
      currencyHistory: (company.currencyHistory ?? []).map((h) => ({ from: h.from, to: h.to, rate: h.rate, changedAt: h.changedAt })).reverse(),
    },
    structure,
    canEdit: hasRole(req.user.role, "admin"),
  });
}

// POST /api/company/:kind
export async function createItem(req, res) {
  const kind = kindOf(req);
  const companyId = await resolveCompanyId(req);
  const input = await checkFields(kind, SCHEMAS[kind].parse(req.body ?? {}), companyId);
  const doc = await STRUCTURE_MODELS[kind].create({ ...input, company: companyId });
  await recordHistory(req, { companyId, type: kind, after: toPublic[kind](doc) });
  res.status(201).json({ item: toPublic[kind](doc) });
}

// PUT /api/company/:kind/:id
export async function updateItem(req, res) {
  const kind = kindOf(req);
  const companyId = await resolveCompanyId(req);
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `${LABELS[kind]} not found`, "NOT_FOUND");
  const doc = await STRUCTURE_MODELS[kind].findOne({ _id: id, company: companyId });
  if (!doc) throw new HttpError(404, `${LABELS[kind]} not found`, "NOT_FOUND");
  const before = toPublic[kind](doc);
  doc.set(await checkFields(kind, SCHEMAS[kind].parse(req.body ?? {}), companyId));
  await doc.save();
  await recordHistory(req, { companyId, type: kind, before, after: toPublic[kind](doc) });
  res.json({ item: toPublic[kind](doc) });
}

// DELETE /api/company/:kind/:id — removes links to the item everywhere it's used
export async function deleteItem(req, res) {
  const kind = kindOf(req);
  const companyId = await resolveCompanyId(req);
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `${LABELS[kind]} not found`, "NOT_FOUND");
  const doc = await STRUCTURE_MODELS[kind].findOne({ _id: id, company: companyId });
  if (!doc) throw new HttpError(404, `${LABELS[kind]} not found`, "NOT_FOUND");

  const scope = { company: companyId };
  let note = "";
  if (kind === "locations") {
    const [scenarios, incidents, impacts, projects] = await Promise.all([
      RiskScenario.updateMany({ ...scope, locations: doc._id }, { $pull: { locations: doc._id } }),
      Incident.updateMany({ ...scope, locations: doc._id }, { $pull: { locations: doc._id } }),
      BusinessImpact.updateMany({ ...scope, locations: doc._id }, { $pull: { locations: doc._id } }),
      Project.updateMany({ ...scope, locations: doc._id }, { $pull: { locations: doc._id } }),
    ]);
    note = affected("Also removed from", [
      [scenarios.modifiedCount, "risk scenario", "risk scenarios"],
      [incidents.modifiedCount, "incident", "incidents"],
      [impacts.modifiedCount, "business impact analysis", "business impact analyses"],
      [projects.modifiedCount, "project", "projects"],
    ]);
  }
  if (kind === "businessUnits") {
    const { modifiedCount } = await Location.updateMany({ ...scope, businessUnit: doc._id }, { $set: { businessUnit: null } });
    note = affected("Also removed from", [[modifiedCount, "location", "locations"]]);
  }
  if (kind === "insurers") {
    // Keep the name on the incidents so their loss split stays the same
    const { modifiedCount } = await Incident.updateMany({ ...scope, insurerId: doc._id }, { $set: { insurerId: null, insurer: doc.name } });
    note = affected("The name was kept on", [[modifiedCount, "incident", "incidents"]]);
  }
  await doc.deleteOne();
  await recordHistory(req, { companyId, type: kind, before: toPublic[kind](doc), note });
  res.json({ ok: true });
}

const currencySchema = z.object({
  currency: z.string().trim().min(1, "Enter the new currency").max(10).transform((v) => v.toUpperCase()),
  rate: z.coerce.number().gt(0, "The exchange rate must be above 0").max(1e9),
});

// PUT /api/company/currency — like "Change Currency" in the old app: converts every stored amount
export async function changeCurrency(req, res) {
  const { currency, rate } = currencySchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const company = await Company.findById(companyId);
  if (!company) throw new HttpError(404, "Company not found", "NOT_FOUND");
  const from = company.currency ?? "NOK";
  if (currency === from && rate === 1) throw new HttpError(400, "Nothing to change", "VALIDATION");

  const scope = { company: companyId };
  if (rate !== 1) {
    await Promise.all([
      RiskScenario.updateMany(scope, {
        $mul: {
          lossEstimate: rate,
          netIncomeLoss: rate,
          "recommendations.$[].targetLoss": rate,
          "recommendations.$[].targetNetIncomeLoss": rate,
          "recommendations.$[].implementationCost": rate,
          "recommendations.$[].annualOperationCost": rate,
        },
      }),
      Incident.updateMany(scope, { $mul: { paidLoss: rate, lossReserves: rate, retainedLoss: rate, gain: rate } }),
      BusinessImpact.updateMany(scope, { $mul: { monthlyGrossProfit: rate, "factors.$[].extraCost": rate } }),
      Location.updateMany(scope, { $mul: { annualRevenue: rate, grossProfit: rate } }),
      FinancingSettings.updateMany(scope, { $mul: { "deductibles.$[]": rate } }),
    ]);
  }
  company.currency = currency;
  company.currencyHistory.push({ from, to: currency, rate, changedAt: new Date(), changedBy: req.user._id });
  await company.save();
  await recordHistory(req, {
    companyId,
    type: "currency",
    note: rate === 1 ? "" : `All stored amounts were converted (1 ${from} = ${rate} ${currency})`,
    changes: [{ label: "Currency", before: from, after: currency }],
  });
  res.json({ currency, history: company.currencyHistory.map((h) => ({ from: h.from, to: h.to, rate: h.rate, changedAt: h.changedAt })).reverse() });
}
