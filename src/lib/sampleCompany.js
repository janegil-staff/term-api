// src/lib/sampleCompany.js
// Creates and removes the sample company (used by "npm run seed" and the superadmin
// Sample data card). Everything goes through the API's own controllers, so the data is
// validated and calculated exactly like real input, and ends up in the History tab with the
// dates and people from sampleHistory.js. Real companies are never touched.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { BCRYPT_ROUNDS } from "../controllers/authController.js";
import * as analytics from "../controllers/analyticsController.js";
import * as companySetup from "../controllers/companySetupController.js";
import * as financing from "../controllers/financingController.js";
import * as incidents from "../controllers/incidentController.js";
import * as reports from "../controllers/reportController.js";
import * as scenarios from "../controllers/scenarioController.js";
import * as strategy from "../controllers/strategyController.js";
import { BusinessImpact } from "../models/BusinessImpact.js";
import { Company, toPublicCompany } from "../models/Company.js";
import { STRUCTURE_MODELS } from "../models/CompanyStructure.js";
import { FinancingSettings } from "../models/FinancingSettings.js";
import { HistoryEntry } from "../models/HistoryEntry.js";
import { Incident } from "../models/Incident.js";
import { Report } from "../models/Report.js";
import { RiskScenario } from "../models/RiskScenario.js";
import { ScenarioCorrelation } from "../models/ScenarioCorrelation.js";
import { StrategySettings } from "../models/StrategySettings.js";
import { User, toPublicUser } from "../models/User.js";
import { recordHistory } from "./history.js";
import * as data from "./sampleData.js";
import * as story from "./sampleHistory.js";

export const SAMPLE_USERNAMES = data.USERS.map((u) => u.username);
export { DEFAULT_COMPANY_NAME } from "./sampleData.js";

const COMPANY_MODELS = [
  RiskScenario, Incident, BusinessImpact, ScenarioCorrelation, Report,
  FinancingSettings, StrategySettings, ...Object.values(STRUCTURE_MODELS), HistoryEntry,
];

/** Records with their own createdAt/updatedAt, by history type. */
const DATED_MODELS = {
  scenario: RiskScenario, incident: Incident, bia: BusinessImpact, correlation: ScenarioCorrelation,
  report: Report, user: User, ...STRUCTURE_MODELS,
};

// Shown as the one who set up the company; not a real account
const TERM_ADMIN = { _id: null, name: "TERM administrator", role: "superadmin" };

/** Runs a controller as `user` and returns what it would have sent as JSON. `at` is the time shown in the history. */
async function run(label, handler, user, at, { body, params = {}, query = {} } = {}) {
  let out;
  const res = { status() { return this; }, json(d) { out = d; return this; }, cookie() { return this; } };
  try {
    await handler({ user, historyAt: at, body, params, query, headers: {}, cookies: {} }, res);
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

/** Gives the records the dates their history says, instead of the moment the sample was made. */
async function matchDatesToHistory(companyId) {
  const entries = await HistoryEntry.find({ company: companyId, type: { $in: Object.keys(DATED_MODELS) } }).select("type entityId at").sort({ at: 1 }).lean();
  const dates = new Map();
  for (const { type, entityId, at } of entries) {
    const d = dates.get(entityId);
    if (d) d.updatedAt = at;
    else dates.set(entityId, { type, createdAt: at, updatedAt: at });
  }
  // Straight to the collection, since Mongoose doesn't let createdAt change
  await Promise.all(
    [...dates].map(([id, { type, ...set }]) => DATED_MODELS[type].collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: set }))
  );
}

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
    const userId = (k) => (k ? String(users[k]._id) : null);
    const actor = (k) => (k === "term" ? TERM_ADMIN : users[k]);
    const at = story.sampleClock();
    const as = (label, handler, { by, ago }, opts) => run(label, handler, actor(by), at(ago), opts);

    /** Creates a record as it first looked, then makes each later change. Returns the record from the last response. */
    const play = async (label, { steps = [], ...first }, final, { create, update, toBody = (v) => v, params = {}, key }) => {
      const [initial, ...later] = story.versions(final, steps);
      let record = (await as(label, create, first, { params, body: toBody(initial) }))[key];
      for (const [i, version] of later.entries()) {
        record = (await as(label, update, steps[i], { params: { ...params, id: record.id }, body: toBody(version, record) }))[key];
      }
      return record;
    };

    /** The same for the company and users, which aren't made through their controllers (those send emails). */
    const note = async (type, { steps = [], ...first }, final) => {
      const all = story.versions(final, steps);
      for (const [i, after] of all.entries()) {
        const { by, ago } = i ? steps[i - 1] : first;
        await recordHistory({ user: actor(by), historyAt: at(ago) }, { companyId: company._id, type, before: all[i - 1] ?? null, after });
      }
    };
    await note("company", story.COMPANY, toPublicCompany(company));
    for (const [k, u] of Object.entries(users)) await note("user", story.USERS[k], toPublicUser(u));
    log(`✔ Company and ${data.USERS.length} users`);

    // Company structure
    const structure = (label, kind, when, final, toBody) =>
      play(label, when, final, { create: companySetup.createItem, update: companySetup.updateItem, params: { kind }, toBody, key: "item" });
    const bu = {};
    for (const { key, ...b } of data.BUSINESS_UNITS) bu[key] = (await structure(`business unit ${b.name}`, "businessUnits", story.BUSINESS_UNITS, b)).id;
    const loc = {};
    for (const { key, bu: unit, ...l } of data.LOCATIONS) {
      loc[key] = (await structure(`location ${l.name}`, "locations", story.LOCATIONS[key], { ...l, businessUnit: bu[unit] })).id;
    }
    const locations = (keys) => pick(loc, keys, "location");
    for (const [i, p] of data.PROJECTS.entries()) {
      await structure(`project ${p.name}`, "projects", story.PROJECTS[i], p, (v) => ({ ...v, locations: locations(v.locations) }));
    }
    const ins = {};
    for (const { key, ...i } of data.INSURERS) ins[key] = (await structure(`insurer ${i.name}`, "insurers", story.INSURERS, i)).id;
    await as("geo zones", companySetup.getCompanySetup, story.INSURERS); // creates the default geo zones
    log(`✔ ${data.LOCATIONS.length} locations, ${data.BUSINESS_UNITS.length} business units, ${data.PROJECTS.length} projects, ${data.INSURERS.length} insurers`);

    // Strategy: the defaults (risk matrix, levels, exposures, control quality), after trying out two changes
    const { toleranceTrial: tolerance, exposureTrial: exposure } = story.STRATEGY;
    const { strategy: s } = await as("strategy", strategy.getStrategy, { by: tolerance.by, ago: tolerance.from });
    const stricter = s.riskLevels[s.riskLevels.findIndex((l) => l.key === s.toleranceLevel) - 1] ?? s.riskLevels.at(-1);
    const setTolerance = (ago, toleranceLevel) => as("risk tolerance", strategy.updateMatrix, { by: tolerance.by, ago }, { body: { matrix: s.matrix, toleranceLevel } });
    await setTolerance(tolerance.from, stricter.key);
    await setTolerance(tolerance.to, s.toleranceLevel);
    const withTrial = (await as("exposure", strategy.addExposure, { by: exposure.by, ago: exposure.from }, { body: { name: exposure.name } })).strategy;
    const { key: trialKey } = withTrial.exposures.find((e) => e.name === exposure.name);
    await as("exposure", strategy.deleteExposure, { by: exposure.by, ago: exposure.to }, { params: { key: trialKey } });

    // Risk scenarios
    const sc = {};
    for (const { key, ...final } of data.SCENARIOS) {
      const toBody = ({ recommendations, ...v }, saved) => ({
        ...v,
        owner: userId(v.owner),
        locations: locations(v.locations),
        recommendations: recommendations.map(({ responsible, ...r }) => ({
          ...r,
          id: saved?.recommendations.find((x) => x.name === r.name)?.id,
          responsible: userId(responsible),
        })),
      });
      sc[key] = (await play(`scenario ${key}`, story.SCENARIOS[key], final, { create: scenarios.createScenario, update: scenarios.updateScenario, toBody, key: "scenario" })).id;
    }
    log(`✔ ${data.SCENARIOS.length} risk scenarios with recommendations`);

    // Incidents: reported to TERM the day they were reported, or together when the company started
    const incidentBody = ({ ago, reportedAfter, scenario, owner, insurer, ...i }) => ({
      ...i,
      dateIncurred: data.daysAgo(ago),
      dateReported: data.daysAgo(Math.max(0, ago - reportedAfter)),
      scenario: scenario ? sc[scenario] : null,
      locations: locations(i.locations),
      owner: userId(owner),
      insurerId: insurer ? ins[insurer] : null,
    });
    for (const [i, final] of data.INCIDENTS.entries()) {
      const when = { ago: Math.min(story.INCIDENTS_IMPORTED, final.ago - final.reportedAfter), by: final.owner, steps: story.INCIDENT_STEPS[i + 1] };
      await play(`incident "${final.description}"`, when, final, { create: incidents.createIncident, update: incidents.updateIncident, toBody: incidentBody, key: "incident" });
    }
    const { ago: twiceAgo, deletedAgo, by: twiceBy } = story.INCIDENT_TWICE;
    const { incident: twice } = await as("incident registered twice", incidents.createIncident, { by: twiceBy, ago: twiceAgo }, { body: incidentBody(data.INCIDENTS.at(-1)) });
    await as("incident registered twice", incidents.deleteIncident, { by: twiceBy, ago: deletedAgo }, { params: { id: twice.id } });
    log(`✔ ${data.INCIDENTS.length} incidents`);

    // Financing
    for (const { deductibles = data.DEDUCTIBLES, ...when } of story.DEDUCTIBLES) {
      await as("deductibles", financing.updateDeductibles, when, { body: { deductibles } });
    }
    for (const { withoutDevelopment, ...when } of story.LOSS_FACTORS) {
      const lossFactors = data.lossFactors().map((f) => (withoutDevelopment ? { ...f, developmentFactors: {} } : f));
      await as("loss factors", financing.updateLossFactors, when, { body: { lossFactors } });
    }
    log("✔ Deductibles and loss development factors");

    // Analytics
    for (const [i, { createScenario, ...final }] of data.BIAS.entries()) {
      const { scenarioAgo, ...when } = story.BIAS[i];
      const toBody = (v) => ({ ...v, exposure: "business_interruption", owner: userId(v.owner), locations: locations(v.locations) });
      const bia = await play(`BIA ${final.description}`, when, final, { create: analytics.createBia, update: analytics.updateBia, toBody, key: "bia" });
      if (createScenario) await as(`scenario from ${final.description}`, analytics.createScenarioFromBia, { by: when.by, ago: scenarioAgo }, { params: { id: bia.id } });
    }
    for (const [i, { a, b, ...c }] of data.CORRELATIONS.entries()) {
      const final = { ...c, scenarioA: sc[a], scenarioB: sc[b] };
      await play(`correlation ${c.name}`, story.CORRELATIONS[i], final, { create: analytics.createCorrelation, update: analytics.updateCorrelation, key: "correlation" });
    }
    log(`✔ ${data.BIAS.length} business impact analyses and ${data.CORRELATIONS.length} correlations`);

    // Reports: made from a template, so later versions keep the elements it gave them
    for (const [i, final] of data.REPORTS.entries()) {
      const toBody = (v, saved) => (saved ? { ...v, owner: saved.owner, blocks: saved.blocks } : v);
      await play(`report ${final.title}`, story.REPORTS[i], final, { create: reports.createReport, update: reports.updateReport, toBody, key: "report" });
    }
    log(`✔ ${data.REPORTS.length} reports`);

    await matchDatesToHistory(company._id);
    log(`✔ ${await HistoryEntry.countDocuments({ company: company._id })} changes in the history`);

    return { company, users: data.USERS };
  } catch (err) {
    // Don't leave half a company behind
    for (const Model of COMPANY_MODELS) await Model.deleteMany({ company: company._id });
    await User.deleteMany({ company: company._id });
    await Company.deleteOne({ _id: company._id });
    throw err;
  }
}
