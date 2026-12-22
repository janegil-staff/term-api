// src/lib/sampleCompany.js
// Creates and removes the sample company (used by "npm run seed" and the superadmin
// Sample data card). Everything goes through the API's own controllers, so the data is
// validated and calculated exactly like real input. Real companies are never touched.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { BCRYPT_ROUNDS } from "../controllers/authController.js";
import * as analytics from "../controllers/analyticsController.js";
import * as companySetup from "../controllers/companySetupController.js";
import * as financing from "../controllers/financingController.js";
import * as incidents from "../controllers/incidentController.js";
import * as reports from "../controllers/reportController.js";
import * as scenarios from "../controllers/scenarioController.js";
import * as strategy from "../controllers/strategyController.js";
import { BusinessImpact } from "../models/BusinessImpact.js";
import { Company } from "../models/Company.js";
import { STRUCTURE_MODELS } from "../models/CompanyStructure.js";
import { FinancingSettings } from "../models/FinancingSettings.js";
import { HistoryEntry } from "../models/HistoryEntry.js";
import { Incident } from "../models/Incident.js";
import { Report } from "../models/Report.js";
import { RiskScenario } from "../models/RiskScenario.js";
import { ScenarioCorrelation } from "../models/ScenarioCorrelation.js";
import { StrategySettings } from "../models/StrategySettings.js";
import { User } from "../models/User.js";
import * as data from "./sampleData.js";

export const SAMPLE_USERNAMES = data.USERS.map((u) => u.username);
export { DEFAULT_COMPANY_NAME } from "./sampleData.js";

const COMPANY_MODELS = [
  RiskScenario, Incident, BusinessImpact, ScenarioCorrelation, Report,
  FinancingSettings, StrategySettings, ...Object.values(STRUCTURE_MODELS), HistoryEntry,
];

/** Runs a controller as `user` and returns what it would have sent as JSON. */
async function run(label, handler, user, { body, params = {}, query = {} } = {}) {
  let out;
  const res = { status() { return this; }, json(d) { out = d; return this; }, cookie() { return this; } };
  try {
    await handler({ user, body, params, query, headers: {}, cookies: {} }, res);
  } catch (err) {
    const detail = err.issues ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : err.message;
    throw new Error(`${label}: ${detail}`);
  }
  return out;
}

const pick = (map, keys, what) =>
  keys.map((k) => {
    if (!map[k]) throw new Error(`Unknown ${what} "${k}" in sample data`);
    return map[k];
  });

/** Removes every sample company with all its data and users. Real companies are never touched. */
export async function removeSampleCompanies(log = console.log) {
  const companies = await Company.find({ sample: true }).select("name");
  if (!companies.length) {
    log("No sample company found.");
    return 0;
  }
  const ids = companies.map((c) => c._id);
  for (const Model of COMPANY_MODELS) await Model.deleteMany({ company: { $in: ids } });
  const { deletedCount: users } = await User.deleteMany({ company: { $in: ids } });
  await Company.deleteMany({ _id: { $in: ids }, sample: true });
  for (const c of companies) log(`✔ Removed ${c.name}`);
  log(`  (${users} sample users deleted)`);
  return companies.length;
}

/** The sample company with how much data it holds, or null. */
export async function sampleCompanyStatus() {
  const company = await Company.findOne({ sample: true }).sort({ createdAt: -1 });
  if (!company) return null;
  const scope = { company: company._id };
  const [scenarioCount, incidentCount, biaCount, correlationCount, reportCount, locationCount, users] = await Promise.all([
    RiskScenario.countDocuments(scope),
    Incident.countDocuments(scope),
    BusinessImpact.countDocuments(scope),
    ScenarioCorrelation.countDocuments(scope),
    Report.countDocuments(scope),
    STRUCTURE_MODELS.locations.countDocuments(scope),
    User.find(scope).select("name username email role").sort({ name: 1 }),
  ]);
  return {
    id: String(company._id),
    name: company.name,
    createdAt: company.createdAt,
    counts: { scenarios: scenarioCount, incidents: incidentCount, bias: biaCount, correlations: correlationCount, reports: reportCount, locations: locationCount },
    users: users.map((u) => ({ id: String(u._id), name: u.name, username: u.username, email: u.email, role: u.role })),
  };
}

/**
 * Creates the sample company with users, structure, scenarios, incidents, financing,
 * analyses and reports. Without a password the users get one nobody knows, so they
 * can't sign in until a superadmin sets one on the Users page.
 */
export async function seedSampleCompany({ name = data.DEFAULT_COMPANY_NAME, password = null, log = console.log } = {}) {
  const existing = await Company.findOne({ name }).collation({ locale: "en", strength: 2 });
  if (existing) {
    throw new Error(
      existing.sample
        ? `"${name}" already exists. Run "npm run seed:reset" to recreate it.`
        : `A real company is already called "${name}". Pick another name with --company.`
    );
  }
  const taken = await User.find({ $or: [{ username: { $in: SAMPLE_USERNAMES } }, { email: { $in: data.USERS.map((u) => u.email) } }] }).select("email");
  if (taken.length) throw new Error(`These sample users already exist: ${taken.map((u) => u.email).join(", ")}`);

  const company = await Company.create({ name, maxUsers: 10, currency: "NOK", sample: true });
  try {
    // Users
    const passwordHash = await bcrypt.hash(password ?? randomBytes(32).toString("base64url"), BCRYPT_ROUNDS);
    const users = {};
    for (const u of data.USERS) {
      users[u.key] = await User.create({ name: u.name, username: u.username, email: u.email, role: u.role, company: company._id, passwordHash });
    }
    const admin = users.ingrid;
    const userId = (k) => (k ? String(users[k]._id) : null);
    const as = (label, handler, opts) => run(label, handler, admin, opts);
    log(`✔ Company and ${data.USERS.length} users`);

    // Strategy: the defaults (risk matrix, levels, exposures, control quality)
    await as("strategy", strategy.getStrategy);

    // Company structure
    const bu = {};
    for (const b of data.BUSINESS_UNITS) {
      bu[b.key] = (await as(`business unit ${b.name}`, companySetup.createItem, { params: { kind: "businessUnits" }, body: { name: b.name, description: b.description } })).item.id;
    }
    const loc = {};
    for (const { key, bu: unit, ...l } of data.LOCATIONS) {
      loc[key] = (await as(`location ${l.name}`, companySetup.createItem, { params: { kind: "locations" }, body: { ...l, businessUnit: bu[unit] } })).item.id;
    }
    for (const p of data.PROJECTS) {
      await as(`project ${p.name}`, companySetup.createItem, { params: { kind: "projects" }, body: { ...p, locations: pick(loc, p.locations, "location") } });
    }
    const ins = {};
    for (const { key, ...i } of data.INSURERS) {
      ins[key] = (await as(`insurer ${i.name}`, companySetup.createItem, { params: { kind: "insurers" }, body: i })).item.id;
    }
    await as("geo zones", companySetup.getCompanySetup); // creates the default geo zones
    log(`✔ ${data.LOCATIONS.length} locations, ${data.BUSINESS_UNITS.length} business units, ${data.PROJECTS.length} projects, ${data.INSURERS.length} insurers`);

    // Risk scenarios
    const sc = {};
    for (const { key, owner, locations, recommendations, ...s } of data.SCENARIOS) {
      const body = {
        ...s,
        owner: userId(owner),
        locations: pick(loc, locations, "location"),
        recommendations: recommendations.map(({ responsible, ...r }) => ({ ...r, responsible: userId(responsible) })),
      };
      sc[key] = (await as(`scenario ${key}`, scenarios.createScenario, { body })).scenario.id;
    }
    log(`✔ ${data.SCENARIOS.length} risk scenarios with recommendations`);

    // Incidents
    for (const { ago, reportedAfter, scenario, locations, owner, insurer, ...i } of data.INCIDENTS) {
      const body = {
        ...i,
        dateIncurred: data.daysAgo(ago),
        dateReported: data.daysAgo(Math.max(0, ago - reportedAfter)),
        scenario: scenario ? sc[scenario] : null,
        locations: pick(loc, locations, "location"),
        owner: userId(owner),
        insurerId: insurer ? ins[insurer] : null,
      };
      await as(`incident "${i.description}"`, incidents.createIncident, { body });
    }
    log(`✔ ${data.INCIDENTS.length} incidents`);

    // Financing
    await as("deductibles", financing.updateDeductibles, { body: { deductibles: data.DEDUCTIBLES } });
    await as("loss factors", financing.updateLossFactors, { body: { lossFactors: data.lossFactors() } });
    log("✔ Deductibles and loss development factors");

    // Analytics
    for (const { owner, locations, createScenario, ...b } of data.BIAS) {
      const { bia } = await as(`BIA ${b.description}`, analytics.createBia, {
        body: { ...b, exposure: "business_interruption", owner: userId(owner), locations: pick(loc, locations, "location") },
      });
      if (createScenario) await as(`scenario from ${b.description}`, analytics.createScenarioFromBia, { params: { id: bia.id } });
    }
    for (const { a, b, ...c } of data.CORRELATIONS) {
      await as(`correlation ${c.name}`, analytics.createCorrelation, { body: { ...c, scenarioA: sc[a], scenarioB: sc[b] } });
    }
    log(`✔ ${data.BIAS.length} business impact analyses and ${data.CORRELATIONS.length} correlations`);

    // Reports
    for (const r of data.REPORTS) await as(`report ${r.title}`, reports.createReport, { body: r });
    log(`✔ ${data.REPORTS.length} reports`);

    return { company, users: data.USERS };
  } catch (err) {
    // Don't leave half a company behind
    for (const Model of COMPANY_MODELS) await Model.deleteMany({ company: company._id });
    await User.deleteMany({ company: company._id });
    await Company.deleteOne({ _id: company._id });
    throw err;
  }
}
