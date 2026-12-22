// src/lib/sampleHistory.js
// The story behind the sample data: when each record was made, by whom, and what changed later.
// sampleCompany.js plays it through the API's own controllers, so the History tab reads like a
// real company that has used TERM for just over a year.
//
//   ago    days before today
//   by     user key from sampleData.js, or "term" for TERM's own administrator
//   was    how the record looked before that step. The last step always ends at sampleData.js,
//          so the sample data itself is changed there, not here.
//          Items in a list are matched by name: null = not added yet.

export const COMPANY = { ago: 400, by: "term", steps: [{ ago: 250, by: "term", was: { maxUsers: 5 } }] };

export const USERS = {
  ingrid: { ago: 400, by: "term" },
  kari: { ago: 399, by: "ingrid" },
  ola: { ago: 399, by: "ingrid" },
  lars: { ago: 399, by: "ingrid", steps: [{ ago: 210, by: "ingrid", was: { role: "user" } }] },
};

export const BUSINESS_UNITS = { ago: 398, by: "ingrid" };
export const INSURERS = { ago: 396, by: "ingrid" };

export const LOCATIONS = {
  oslo: { ago: 397, by: "ingrid", steps: [{ ago: 122, by: "ingrid", was: { annualRevenue: 395e6, grossProfit: 91e6 } }] },
  bergen: { ago: 397, by: "ingrid", steps: [{ ago: 122, by: "ingrid", was: { annualRevenue: 238e6, grossProfit: 28.8e6 } }] },
  trondheim: { ago: 397, by: "ingrid" },
  gothenburg: { ago: 397, by: "ingrid" },
  hamburg: { ago: 397, by: "ingrid", steps: [{ ago: 368, by: "ingrid", was: { name: "Hamburg warehouse" } }] },
};

/** In the same order as PROJECTS in sampleData.js. */
export const PROJECTS = [
  { ago: 160, by: "ingrid" },
  { ago: 395, by: "ingrid", steps: [{ ago: 306, by: "ingrid", was: { locations: ["oslo", "bergen"] } }] },
];

export const STRATEGY = {
  // Tried out, then changed back: the company ends with TERM's default strategy
  toleranceTrial: { from: 394, to: 366, by: "ingrid" },
  exposureTrial: { name: "Drone operations", from: 392, to: 295, by: "ingrid" },
};

const added = null;
const assigned = { status: "assigned" };

export const SCENARIOS = {
  fire: { ago: 388, by: "kari", steps: [
    { ago: 250, by: "ola", was: { recommendations: { "Thermal imaging of electrical boards twice a year": assigned } } },
    { ago: 198, by: "kari", was: { lossEstimate: 38e6, netIncomeLoss: 15e6, recommendations: { "Sprinklers in the high-bay racking": added } } },
    { ago: 38, by: "kari", was: { causes: "Hot work during maintenance, electrical faults." } },
  ] },
  bi_fire: { ago: 388, by: "ingrid", steps: [
    { ago: 175, by: "ingrid", was: { recommendations: { "Standby agreement for temporary warehouse space": added } } },
    { ago: 63, by: "ingrid", was: { netIncomeLoss: 22e6 } },
  ] },
  ransomware: { ago: 386, by: "ola", steps: [
    { ago: 299, by: "ola", was: { probability: "remote", recommendations: { "Endpoint detection and response on all PCs and servers": added } } },
    { ago: 240, by: "ola", was: { recommendations: { "Offline backups with monthly restore tests": assigned } } },
    { ago: 180, by: "ingrid", was: { recommendations: { "Cyber insurance": added } } },
  ] },
  forklift: { ago: 384, by: "kari", steps: [
    { ago: 265, by: "kari", was: { probability: "occasional", recommendations: { "Physical barriers between walkways and traffic lanes": assigned } } },
    { ago: 110, by: "kari", was: { recommendations: { "Proximity warning sensors on forklifts": added } } },
  ] },
  truck: { ago: 380, by: "ola", steps: [
    { ago: 88, by: "ola", was: { lossEstimate: 10e6, recommendations: { "Winter driving course for all drivers": added } } },
  ] },
  fx: { ago: 376, by: "ingrid", steps: [{ ago: 205, by: "ingrid", was: { recommendations: { "Hedge 12 months of EUR costs": assigned } } }] },
  supplier: { ago: 370, by: "ola", steps: [
    { ago: 215, by: "ingrid", was: { owner: "ola" } },
    { ago: 130, by: "kari", was: { controlQuality: "poor", currentControl: "None.", recommendations: { "Approve a second supplier": added } } },
  ] },
  flood: { ago: 352, by: "ola", steps: [{ ago: 158, by: "ingrid", was: { recommendations: { "Removable flood barriers at the loading doors": assigned } } }] },
  gdpr: { ago: 341, by: "ingrid", steps: [{ ago: 170, by: "ola", was: { recommendations: { "Penetration test of the customer portal": assigned } } }] },
  theft: { ago: 335, by: "kari", steps: [
    { ago: 17, by: "kari", was: { probability: "remote", recommendations: { "Camera surveillance and access control on the yard": added } } },
  ] },
  planner: { ago: 328, by: "ingrid", steps: [{ ago: 145, by: "ingrid", was: { recommendations: { "Cross-train a second planner and document routes": assigned } } }] },
  reputation: { ago: 320, by: "ingrid", steps: [{ ago: 102, by: "ingrid", was: { severity: "significant", netIncomeLoss: 9e6 } }] },
  diesel: { ago: 312, by: "ola", steps: [
    { ago: 115, by: "ola", was: { recommendations: { "Replace with a double-walled tank with overfill alarm": assigned } } },
  ] },
  erp: { ago: 304, by: "ingrid", steps: [
    { ago: 55, by: "ingrid", was: { description: "The ERP replacement is delayed by six months", lossEstimate: 3e6 } },
  ] },
};

/** Incidents older than the company's time in TERM were registered together, after the scenarios they belong to. */
export const INCIDENTS_IMPORTED = 302;

/** Later changes per incident, by its number (1 = IN-0001). */
export const INCIDENT_STEPS = {
  11: [{ ago: 270, by: "kari", was: { status: "open", paidLoss: 3e5, lossReserves: 1.5e5 } }],
  13: [
    { ago: 172, by: "kari", was: { paidLoss: 0, lossReserves: 4e5, reference: "" } },
    { ago: 66, by: "kari", was: { paidLoss: 2.5e5, lossReserves: 2.5e5 } },
  ],
  15: [{ ago: 52, by: "ola", was: { paidLoss: 0, lossReserves: 7e4 } }],
  17: [{ ago: 14, by: "kari", was: { lossReserves: 5e4 } }],
};

/** The last incident was registered twice by mistake; the copy was deleted. */
export const INCIDENT_TWICE = { ago: 19, deletedAgo: 18, by: "kari" };

export const DEDUCTIBLES = [
  { ago: 290, by: "ingrid", deductibles: [100_000, 500_000, 1_000_000] },
  { ago: 62, by: "ingrid" }, // the values in sampleData.js
];
/** First the trend factors and weights, then the development factors. */
export const LOSS_FACTORS = [{ ago: 288, by: "ingrid", withoutDevelopment: true }, { ago: 28, by: "ingrid" }];

/** In the same order as BIAS, CORRELATIONS and REPORTS in sampleData.js. */
export const BIAS = [
  { ago: 150, by: "kari", steps: [{ ago: 33, by: "kari", was: { factors: { "Temporary warehouse, reduced capacity": { extraCost: 1.8e6 }, "Customers lost to competitors": added } } }] },
  { ago: 135, by: "ola", scenarioAgo: 128 },
  { ago: 95, by: "ola" },
];
export const CORRELATIONS = [
  { ago: 148, by: "kari", steps: [{ ago: 34, by: "kari", was: { aToB: 0.6 } }] },
  { ago: 126, by: "ola" },
  { ago: 94, by: "ola" },
  { ago: 84, by: "ingrid" },
];
export const REPORTS = [
  { ago: 80, by: "ingrid", steps: [{ ago: 45, by: "ingrid", was: { title: "Risk Management Report (draft)" } }] },
  { ago: 70, by: "ingrid" },
  { ago: 58, by: "ingrid" },
];

/* ---------- playing it back ---------- */

function undo(record, was) {
  const out = { ...record };
  for (const [key, value] of Object.entries(was)) {
    const byName = Array.isArray(record[key]) && value && !Array.isArray(value);
    if (!byName) {
      out[key] = value;
      continue;
    }
    const unknown = Object.keys(value).find((name) => !record[key].some((item) => item.name === name));
    if (unknown) throw new Error(`Sample history: no ${key} called "${unknown}"`);
    out[key] = record[key].flatMap((item) => (item.name in value ? (value[item.name] === null ? [] : [{ ...item, ...value[item.name] }]) : [item]));
  }
  return out;
}

/** Every version of a record, oldest first: [first, after step 1, …, final]. */
export function versions(final, steps = []) {
  return steps.reduceRight((out, step) => [undo(out[0], step.was), ...out], [final]);
}

/** Turns "days ago" into times during the working day, in the order they're asked for. */
export function sampleClock(now = new Date()) {
  const used = new Map();
  return (ago) => {
    const n = used.get(ago) ?? 0;
    used.set(ago, n + 1);
    const minutes = 7 * 60 + ((ago * 47) % 150) + n * 13;
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ago, 0, minutes));
  };
}
