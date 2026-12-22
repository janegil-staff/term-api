// src/lib/history.js
// Adds a line to the company's change history. Controllers call this after a successful save:
//
//   const before = toPublicScenario(scenario);
//   ...save...
//   await recordHistory(req, { companyId, type: "scenario", before, after: toPublicScenario(scenario) });
//
// Only `after` = created, only `before` = deleted, both = updated. Saving without changing anything adds nothing.
import { BusinessUnit, Insurer, Location } from "../models/CompanyStructure.js";
import { Company } from "../models/Company.js";
import { HistoryEntry } from "../models/HistoryEntry.js";
import { RiskScenario, formatRef } from "../models/RiskScenario.js";
import { StrategySettings } from "../models/StrategySettings.js";
import { User } from "../models/User.js";
import { capChanges, diffParts, listParts } from "./historyDiff.js";
import { HISTORY_TYPES, namesFrom } from "./historyFields.js";

/** affected("Also removed from", [[2, "incident", "incidents"], [0, …]]) → "Also removed from 2 incidents" */
export function affected(lead, counts) {
  const parts = counts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  return parts.length ? `${lead} ${parts.join(", ")}` : "";
}

const nameMap = async (Model, companyId) => new Map((await Model.find({ company: companyId }).select("name").lean()).map((d) => [String(d._id), d.name]));

const LOOKUPS = {
  people: (id) => nameMap(User, id),
  locations: (id) => nameMap(Location, id),
  insurers: (id) => nameMap(Insurer, id),
  businessUnits: (id) => nameMap(BusinessUnit, id),
  scenarios: async (id) => new Map((await RiskScenario.find({ company: id }).select("ref").lean()).map((s) => [String(s._id), formatRef(s.ref)])),
  strategy: (id) => StrategySettings.findOne({ company: id }).lean(),
};

async function loadNames(companyId, needs) {
  const [company, ...found] = await Promise.all([Company.findById(companyId).select("currency").lean(), ...needs.map((k) => LOOKUPS[k](companyId))]);
  return namesFrom({ currency: company?.currency ?? "NOK", ...Object.fromEntries(needs.map((k, i) => [k, found[i]])) });
}

/**
 * @param {object} entry
 * @param {string} entry.companyId
 * @param {string} entry.type       a key of HISTORY_TYPES
 * @param {object} [entry.before]   public shape before the change
 * @param {object} [entry.after]    public shape after the change
 * @param {string} [entry.title]    overrides the record's own name
 * @param {string} [entry.note]     extra context, e.g. "Copied from RS-0003"
 * @param {Array}  [entry.changes]  extra { label, before, after } lines
 */
export async function recordHistory(req, { companyId, type, before = null, after = null, title, note = "", changes = [] }) {
  if (!companyId) return; // superadmin accounts don't belong to a company
  try {
    const { area, needs, describe } = HISTORY_TYPES[type];
    const names = await loadNames(companyId, needs);
    const was = before && describe(before, names);
    const now = after && describe(after, names);
    const current = now ?? was ?? describe({}, names);

    const found = was && now ? diffParts(was.parts, now.parts) : now ? listParts(now.parts, "after") : was ? listParts(was.parts, "before") : [];
    const all = [...found, ...changes.map((c) => ({ before: null, after: null, ...c }))];
    const action = was && !now ? "deleted" : now && !was ? "created" : "updated";
    if (action === "updated" && !all.length && !note) return;

    await HistoryEntry.create({
      company: companyId,
      at: req.historyAt ?? new Date(), // only the sample data sets historyAt
      actor: { id: req.user._id, name: req.user.name, role: req.user.role },
      area,
      action,
      type,
      entityId: (after ?? before)?.id ?? [type, title].filter(Boolean).join(":"), // e.g. "strategy:Risk matrix"
      ref: current.ref ?? null,
      title: title ?? current.title,
      note,
      ...capChanges(all),
    });
  } catch (err) {
    // The change itself is already saved, so don't tell the user it failed
    console.error(`[history] couldn't record a change to ${type} in company ${companyId}:`, err);
  }
}
