// src/lib/historyFields.js
// How each kind of record reads in the change history: its area, name, and the fields worth following.
// `describe(record, names)` takes the public shape (toPublicScenario etc.) and returns { ref?, title, parts }.
import { INCIDENT_STATUSES, INCIDENT_TYPES, POTENTIAL_EFFECTS, RECOMMENDATION_STATUSES, RISK_TREATMENTS } from "./assessmentOptions.js";
import { countryName } from "./countries.js";
import { blocks, field, list } from "./historyDiff.js";
import { riskLevelKey } from "./riskMath.js";
import { ROLE_LABELS } from "./roles.js";

const NONE = "None";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const num = (v) => number.format(v ?? 0);
const percent = (v) => `${num((v ?? 0) * 100)}%`;
const date = (iso) => (iso ? day.format(new Date(iso)) : null);
const labelOf = (options, key) => options.find((o) => o.key === key)?.label ?? key ?? NONE;
const firstLine = (s) => {
  const line = (s ?? "").trim().split("\n")[0];
  return line.length > 140 ? `${line.slice(0, 140)}…` : line;
};
const sorted = (ids) => [...ids].sort();

/** Numbers repeated names, so items without ids can still be matched. */
function byNameId(items) {
  const seen = new Map();
  return items.map((item) => {
    const n = (seen.get(item.name) ?? 0) + 1;
    seen.set(item.name, n);
    return { id: `${item.name}#${n}`, ...item };
  });
}

/** Turns ids and keys into names. `lookup` is filled by history.js with what the type needs. */
export function namesFrom({ currency = "NOK", people, locations, insurers, businessUnits, scenarios, strategy } = {}) {
  const from = (map, id, missing) => (id ? map?.get(String(id)) ?? missing : NONE);
  const inStrategy = (what, key, nameKey = "label") => (key ? strategy?.[what]?.find((x) => x.key === key)?.[nameKey] ?? key : NONE);
  return {
    strategy,
    money: (v) => `${currency} ${num(v)}`,
    person: (id) => from(people, id, "A deleted user"),
    insurer: (id) => from(insurers, id, "A deleted insurer"),
    businessUnit: (id) => from(businessUnits, id, "A deleted business unit"),
    scenario: (id) => from(scenarios, id, "A deleted scenario"),
    locations: (ids, none) => (ids.length ? ids.map((id) => from(locations, id, "A deleted location")).sort().join(", ") : none),
    exposure: (key) => inStrategy("exposures", key, "name"),
    probability: (key) => inStrategy("probabilities", key),
    severity: (key) => inStrategy("severities", key),
    control: (key) => inStrategy("controlQualities", key),
    level: (key) => inStrategy("riskLevels", key),
  };
}

const locationsField = (r, n, none = "All locations") => field("locations", "Locations", sorted(r.locations), n.locations(r.locations, none));
const personField = (key, label, id, n) => field(key, label, id, n.person(id));
const moneyField = (key, label, v, n) => field(key, label, v, n.money(v));
const numberField = (key, label, v) => field(key, label, v, num(v));

function scenario(s, n) {
  const level = n.strategy ? riskLevelKey(n.strategy, s.probability, s.severity) : null;
  return {
    ref: s.refLabel,
    title: firstLine(s.description),
    parts: [
      field("description", "Description", s.description),
      field("exposure", "Risk exposure", s.exposure, n.exposure(s.exposure)),
      personField("owner", "Owner", s.owner, n),
      locationsField(s, n),
      field("probability", "Probability", s.probability, n.probability(s.probability)),
      field("multiplier", "Multiplier", s.multiplier, num(s.multiplier)),
      field("severity", "Severity", s.severity, n.severity(s.severity)),
      field("riskLevel", "Risk level", level, n.level(level)),
      moneyField("lossEstimate", "Loss estimate", s.lossEstimate, n),
      moneyField("netIncomeLoss", "Net income loss", s.netIncomeLoss, n),
      field("potentialEffect", "Potential effect", s.potentialEffect, labelOf(POTENTIAL_EFFECTS, s.potentialEffect)),
      field("causes", "Causes", s.causes),
      field("impact", "Impact", s.impact),
      field("currentControl", "Current control", s.currentControl),
      field("controlQuality", "Quality of control", s.controlQuality, n.control(s.controlQuality)),
      list("recommendations", "Recommendation", s.recommendations.map((r) => ({
        id: r.id,
        name: r.name,
        fields: [
          field("name", "Name", r.name),
          field("status", "Status", r.status, labelOf(RECOMMENDATION_STATUSES, r.status)),
          field("treatment", "Treatment", r.treatment, labelOf(RISK_TREATMENTS, r.treatment)),
          field("targetDate", "Target date", r.targetDate, date(r.targetDate)),
          field("description", "Description", r.description),
          personField("responsible", "Responsible", r.responsible, n),
          field("targetProbability", "Target probability", r.targetProbability, n.probability(r.targetProbability)),
          numberField("targetMultiplier", "Target multiplier", r.targetMultiplier),
          field("targetSeverity", "Target severity", r.targetSeverity, n.severity(r.targetSeverity)),
          moneyField("targetLoss", "Target loss", r.targetLoss, n),
          moneyField("targetNetIncomeLoss", "Target net income loss", r.targetNetIncomeLoss, n),
          moneyField("implementationCost", "Implementation cost", r.implementationCost, n),
          moneyField("annualOperationCost", "Annual operation cost", r.annualOperationCost, n),
          numberField("lifetimeYears", "Lifetime (years)", r.lifetimeYears),
          field("discountRate", "Discount rate", r.discountRate, `${num(r.discountRate)}%`),
        ],
      }))),
    ],
  };
}

function incident(i, n) {
  const insurer = i.insurerId ? n.insurer(i.insurerId) : i.insurer;
  return {
    ref: i.refLabel,
    title: firstLine(i.description),
    parts: [
      field("description", "Description", i.description),
      field("type", "Type", i.type, labelOf(INCIDENT_TYPES, i.type)),
      field("status", "Status", i.status, labelOf(INCIDENT_STATUSES, i.status)),
      field("reference", "Reference", i.reference),
      personField("owner", "Owner", i.owner, n),
      field("dateIncurred", "Date incurred", i.dateIncurred, date(i.dateIncurred)),
      field("dateReported", "Date reported", i.dateReported, date(i.dateReported)),
      field("exposure", "Risk exposure", i.exposure, n.exposure(i.exposure)),
      field("scenario", "Risk scenario", i.scenario, n.scenario(i.scenario)),
      locationsField(i, n),
      field("causes", "Causes", i.causes),
      field("consequence", "Consequence", i.consequence),
      field("controlSystems", "Control systems", i.controlSystems),
      field("controlQuality", "Quality of control", i.controlQuality, n.control(i.controlQuality)),
      moneyField("paidLoss", "Paid loss", i.paidLoss, n),
      moneyField("lossReserves", "Loss reserves", i.lossReserves, n),
      field("insurer", "Insurer", insurer || null, insurer || NONE),
      moneyField("retainedLoss", "Retained loss", i.retainedLoss, n),
      moneyField("gain", "Gain", i.gain, n),
    ],
  };
}

function bia(b, n) {
  return {
    ref: b.refLabel,
    title: firstLine(b.description),
    parts: [
      field("description", "Description", b.description),
      field("exposure", "Risk exposure", b.exposure, n.exposure(b.exposure)),
      personField("owner", "Owner", b.owner, n),
      locationsField(b, n, NONE),
      moneyField("monthlyGrossProfit", "Monthly gross profit", b.monthlyGrossProfit, n),
      field("scenario", "Risk scenario", b.scenario, n.scenario(b.scenario)),
      list("factors", "Factor", byNameId(b.factors.map((f) => ({
        name: f.name,
        fields: [
          numberField("beginMonth", "Begins (month)", f.beginMonth),
          numberField("endMonth", "Ends (month)", f.endMonth),
          field("reducedLevel", "Business lost", f.reducedLevel, `${num(f.reducedLevel)}%`),
          moneyField("extraCost", "Extra cost", f.extraCost, n),
        ],
      })))),
    ],
  };
}

const correlation = (c, n) => ({
  title: c.name,
  parts: [
    field("name", "Name", c.name),
    field("scenarioA", "Scenario A", c.scenarioA, n.scenario(c.scenarioA)),
    field("scenarioB", "Scenario B", c.scenarioB, n.scenario(c.scenarioB)),
    field("aToB", "A leads to B", c.aToB, percent(c.aToB)),
    field("bToA", "B leads to A", c.bToA, percent(c.bToA)),
    field("description", "Description", c.description),
  ],
});

function strategy(s) {
  const levelName = (key) => s.riskLevels.find((l) => l.key === key)?.label ?? key;
  const axis = (key, label, items, extra = () => []) =>
    list(key, label, items.map((x) => ({
      id: x.key,
      name: x.label,
      fields: [field("label", "Name", x.label), field("description", "Description", x.description ?? ""), ...extra(x)],
    })));
  return {
    title: "Strategy",
    parts: [
      axis("riskLevels", "Risk level", s.riskLevels, (l) => [field("color", "Colour", l.color)]),
      axis("probabilities", "Probability", s.probabilities, (p) => [
        field("perYear", "Times per year", p.perYear, num(p.perYear)),
        field("frequencyLabel", "Frequency", p.frequencyLabel ?? ""),
      ]),
      axis("severities", "Severity", s.severities),
      ...s.probabilities.flatMap((p, r) =>
        s.severities.map((x, c) => field(`cell:${p.key}:${x.key}`, `Matrix: ${p.label} × ${x.label}`, s.matrix[r]?.[c], levelName(s.matrix[r]?.[c])))
      ),
      field("toleranceLevel", "Risk tolerance limit", s.toleranceLevel, levelName(s.toleranceLevel)),
      // Sorted by name, so a rename doesn't also read as a new order
      list("exposures", "Risk exposure", [...s.exposures].sort((a, b) => a.key.localeCompare(b.key)).map((e) => ({
        id: e.key,
        name: e.name,
        fields: [field("name", "Name", e.name), ...s.severities.map((x, i) => field(`definition:${x.key}`, x.label, e.definitions[i] ?? ""))],
      }))),
      axis("controlQualities", "Control quality", s.controlQualities),
    ],
  };
}

const financing = (f, n) => ({
  title: "Financing settings",
  parts: [
    field("deductibles", "Deductibles", f.deductibles, f.deductibles.map(n.money).join(", ")),
    list("lossFactors", "Loss factors", f.lossFactors.map((y) => ({
      id: y.year,
      name: String(y.year),
      fields: [
        numberField("trendFactor", "Trend factor", y.trendFactor),
        field("weight", "Weight", y.weight, percent(y.weight)),
        // A missing development factor means 1.0
        ...(n.strategy?.exposures ?? []).map((e) => numberField(`dev:${e.key}`, e.name, y.developmentFactors[e.key] ?? 1)),
      ],
    }))),
  ],
});

const BLOCK_NAMES = {
  riskMatrix: "Risk matrix",
  riskCatalog: "Risk catalog",
  recommendations: "Recommendations table",
  incidents: "Incidents table",
  bia: "Business impact table",
  chart: "Chart",
};

function report(r, n) {
  let chapter = "";
  const items = (r.blocks ?? []).map((b) => {
    if (b.type === "chapter") chapter = b.title;
    const under = chapter ? ` under “${chapter}”` : "";
    const name = b.type === "chapter" ? `Chapter “${b.title}”` : `${BLOCK_NAMES[b.type] ?? "Text"}${under}`;
    const options = Object.entries(b.options ?? {}).filter(([, v]) => v != null && v !== "").sort(([x], [y]) => x.localeCompare(y));
    return {
      type: b.type,
      name,
      fields: [
        field("title", "Title", b.title),
        field("level", "Level", b.level),
        field("text", "Text", b.text),
        field("options", "Settings", options, options.map(([k, v]) => `${k}: ${v}`).join(", ")),
        field("pageBreakBefore", "Page break before", b.pageBreakBefore, b.pageBreakBefore ? "Yes" : "No"),
      ],
    };
  });
  return {
    ref: r.refLabel,
    title: r.title,
    parts: [
      field("title", "Title", r.title),
      field("subtitle", "Subtitle", r.subtitle),
      personField("owner", "Owner", r.owner, n),
      blocks("blocks", "Element", items),
    ],
  };
}

const named = (item, parts = []) => ({ title: item.name, parts: [field("name", "Name", item.name), ...parts] });
const description = (item) => field("description", "Description", item.description);

const location = (l, n) =>
  named(l, [
    field("country", "Country", l.country, l.country ? countryName(l.country) : NONE),
    field("businessUnit", "Business unit", l.businessUnit, n.businessUnit(l.businessUnit)),
    moneyField("annualRevenue", "Annual revenue", l.annualRevenue, n),
    moneyField("grossProfit", "Gross profit", l.grossProfit, n),
    field("sicCodes", "SIC codes", l.sicCodes.map((s) => [s.code, s.description]), l.sicCodes.map((s) => `${s.code} ${s.description}`.trim()).join(", ")),
  ]);

const user = (u, n) => ({
  title: u.name,
  parts: [
    field("name", "Name", u.name),
    field("email", "Email", u.email),
    field("username", "Login name", u.username),
    field("role", "Role", u.role, ROLE_LABELS[u.role]),
    field("active", "Status", u.active, u.active ? "Active" : "Disabled"),
    field("locationAccess", "Can access", u.locationAccess.all ? "all" : sorted(u.locationAccess.locations), u.locationAccess.all ? "All locations" : n.locations(u.locationAccess.locations, "No locations")),
  ],
});

const company = (c) =>
  named(c, [field("maxUsers", "User licenses", c.maxUsers, num(c.maxUsers)), field("active", "Status", c.active, c.active ? "Active" : "Disabled")]);

/** type → area it's shown under, which names it needs looked up, and how it reads */
export const HISTORY_TYPES = {
  scenario: { area: "scenarios", needs: ["people", "locations", "strategy"], describe: scenario },
  incident: { area: "incidents", needs: ["people", "locations", "strategy", "scenarios", "insurers"], describe: incident },
  bia: { area: "analytics", needs: ["people", "locations", "strategy", "scenarios"], describe: bia },
  correlation: { area: "analytics", needs: ["scenarios"], describe: correlation },
  strategy: { area: "strategy", needs: [], describe: strategy },
  financing: { area: "financing", needs: ["strategy"], describe: financing },
  report: { area: "reports", needs: ["people"], describe: report },
  locations: { area: "company", needs: ["businessUnits"], describe: location },
  businessUnits: { area: "company", needs: [], describe: (b) => named(b, [description(b)]) },
  geoZones: { area: "company", needs: [], describe: (g) => named(g, [field("countries", "Countries", sorted(g.countries), g.countries.map(countryName).sort().join(", "))]) },
  projects: { area: "company", needs: ["locations"], describe: (p, n) => named(p, [description(p), locationsField(p, n, NONE)]) },
  insurers: { area: "company", needs: [], describe: (i) => named(i, [description(i)]) },
  currency: { area: "company", needs: [], describe: () => ({ title: "Currency", parts: [] }) },
  user: { area: "users", needs: ["locations"], describe: user },
  company: { area: "users", needs: [], describe: company },
};
