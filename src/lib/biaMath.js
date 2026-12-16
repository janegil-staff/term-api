// src/lib/biaMath.js
// Business impact analysis: how much a disruption costs over time.
// Copy kept in term-web/src/lib/biaMath.js for live previews.
//
// Each factor reduces the business by a percentage from its begin month up to its end month.
// When factors overlap, the largest reduction in a month counts (they aren't added up).
// BI loss = Σ months (monthly gross profit × reduction) + Σ extra costs.
// Monthly gross profit = the chosen locations' annual gross profit ÷ 12, or the typed amount
// when no locations are chosen.

export const BIA_BUCKETS = [
  [0, 1], [1, 2], [2, 3], [3, 6], [6, 9], [9, 12], [12, 18], [18, 24], [24, 36],
];
export const MAX_MONTHS = 36;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Reduction (0–1) for each month 0..35. */
export function monthlyImpact(factors) {
  const months = Array(MAX_MONTHS).fill(0);
  for (const f of factors ?? []) {
    const level = Math.min(100, Math.max(0, num(f.reducedLevel))) / 100;
    for (let m = Math.max(0, num(f.beginMonth)); m < Math.min(MAX_MONTHS, num(f.endMonth)); m++) {
      months[m] = Math.max(months[m], level);
    }
  }
  return months;
}

/** `locations` is the company's location list ({ id, grossProfit }). */
export function monthlyBasis(bia, locations = []) {
  const chosen = new Set((bia.locations ?? []).map(String));
  if (!chosen.size) return { source: "manual", amount: num(bia.monthlyGrossProfit) };
  const annual = locations.filter((l) => chosen.has(String(l.id))).reduce((s, l) => s + num(l.grossProfit), 0);
  return { source: "locations", amount: annual / 12 };
}

export function biaResults(bia, locations = []) {
  const months = monthlyImpact(bia.factors);
  const { source, amount: basis } = monthlyBasis(bia, locations);
  const buckets = BIA_BUCKETS.map(([from, to]) => {
    const slice = months.slice(from, to);
    return { from, to, impact: slice.reduce((s, x) => s + x, 0) / slice.length };
  });
  const extraCost = (bia.factors ?? []).reduce((s, f) => s + num(f.extraCost), 0);
  const lostGrossProfit = months.reduce((s, x) => s + x * basis, 0);
  return {
    basisSource: source,
    monthlyBasis: basis,
    buckets,
    periodMonths: Math.max(0, ...(bia.factors ?? []).map((f) => Math.min(MAX_MONTHS, num(f.endMonth)))),
    lostGrossProfit,
    extraCost,
    biLoss: lostGrossProfit + extraCost,
  };
}
