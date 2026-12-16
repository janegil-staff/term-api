// src/lib/financingMath.js
// Loss history, ultimate loss and deductible forecasting for the Financing module.
// Copy kept in term-web/src/lib/financingMath.js, which computes the page live.
//
//  - Ultimate loss of a claim = incurred × loss development factor (year, exposure) × trend factor (year).
//    Years missing from the loss factor table use 1.0.
//  - Expected annual loss from history = weighted average of yearly ultimate losses, using the
//    table's weights (years missing from the table get the table's average weight).
//  - At a per-claim deductible D, each claim/event retains min(loss, D) and transfers the rest.
//    `null` means no limit: everything is retained.
//  - Increased limit factor = retained loss at D ÷ retained loss at the smallest deductible.

import { incidentAmounts } from "./incidentMath.js";

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function factorRow(lossFactors, year) {
  return lossFactors.find((f) => f.year === year) ?? null;
}

/** Loss development factor for a claim's accident year and exposure. */
export function developmentFactor(lossFactors, year, exposure) {
  const row = factorRow(lossFactors, year);
  const v = row?.developmentFactors?.[exposure];
  return v > 0 ? v : 1;
}

export function trendFactor(lossFactors, year) {
  const v = factorRow(lossFactors, year)?.trendFactor;
  return v > 0 ? v : 1;
}

export function ultimateLoss(lossFactors, claim) {
  const year = new Date(claim.dateIncurred).getUTCFullYear();
  const incurred = incidentAmounts(claim).incurredLoss;
  return incurred * developmentFactor(lossFactors, year, claim.exposure) * trendFactor(lossFactors, year);
}

/** One row per accident year from `from` to `to` (inclusive). */
export function lossHistory(claims, lossFactors, from, to) {
  const rows = [];
  for (let year = from; year <= to; year++) {
    const ys = claims.filter((c) => new Date(c.dateIncurred).getUTCFullYear() === year);
    const paid = ys.reduce((s, c) => s + num(c.paidLoss), 0);
    const reserves = ys.reduce((s, c) => s + num(c.lossReserves), 0);
    const incurred = paid + reserves;
    const trend = trendFactor(lossFactors, year);
    const ultimate = ys.reduce((s, c) => s + ultimateLoss(lossFactors, c), 0);
    rows.push({
      year,
      count: ys.length,
      paid,
      reserves,
      incurred,
      // Effective development factor for the year (claims of different exposures can differ)
      developmentFactor: incurred > 0 ? ultimate / (incurred * trend) : developmentFactor(lossFactors, year, null),
      trendFactor: trend,
      ultimate,
    });
  }
  return rows;
}

function yearWeights(lossFactors, years) {
  const known = lossFactors.filter((f) => f.weight > 0);
  const fallback = known.length ? known.reduce((s, f) => s + f.weight, 0) / known.length : 1;
  const w = years.map((y) => {
    const row = factorRow(lossFactors, y);
    return row && row.weight > 0 ? row.weight : fallback;
  });
  const total = w.reduce((s, x) => s + x, 0) || 1;
  return w.map((x) => x / total);
}

const split = (loss, deductible) => {
  const retained = deductible == null ? loss : Math.min(loss, deductible);
  return { retained, transferred: loss - retained };
};

/** The recommendation a scenario is expected to end up at: the lowest target loss that isn't waived. */
export function targetSituation(scenario, perYearOf) {
  const current = {
    loss: num(scenario.lossEstimate) + num(scenario.netIncomeLoss),
    frequency: perYearOf(scenario.probability) * num(scenario.multiplier ?? 1),
  };
  const options = (scenario.recommendations ?? [])
    .filter((r) => r.status !== "waived")
    .map((r) => ({
      loss: num(r.targetLoss) + num(r.targetNetIncomeLoss),
      frequency: perYearOf(r.targetProbability) * num(r.targetMultiplier ?? 1),
    }));
  if (!options.length) return current;
  return options.reduce((best, o) => (o.loss * o.frequency < best.loss * best.frequency ? o : best));
}

/**
 * Retained/transferred annual loss per deductible, from claim history, current scenarios
 * and scenario targets. `deductibles` is a list of numbers; "no limit" is added first.
 */
export function lossForecast({ claims, scenarios, lossFactors, probabilities, from, to, deductibles }) {
  const years = [];
  for (let y = from; y <= to; y++) years.push(y);
  const weights = yearWeights(lossFactors, years);
  const ultimates = claims.map((c) => ({ year: new Date(c.dateIncurred).getUTCFullYear(), u: ultimateLoss(lossFactors, c) }));
  const perYearOf = (key) => num(probabilities.find((p) => p.key === key)?.perYear);
  const situations = scenarios.map((s) => ({
    current: { loss: num(s.lossEstimate) + num(s.netIncomeLoss), frequency: perYearOf(s.probability) * num(s.multiplier ?? 1) },
    target: targetSituation(s, perYearOf),
  }));

  const levels = [null, ...[...deductibles].sort((a, b) => b - a)];
  const rows = levels.map((d) => {
    let histRetained = 0;
    let histTransferred = 0;
    years.forEach((y, i) => {
      for (const c of ultimates) {
        if (c.year !== y) continue;
        const s = split(c.u, d);
        histRetained += s.retained * weights[i];
        histTransferred += s.transferred * weights[i];
      }
    });
    const sum = (which) =>
      situations.reduce(
        (acc, s) => {
          const x = split(s[which].loss, d);
          return { retained: acc.retained + x.retained * s[which].frequency, transferred: acc.transferred + x.transferred * s[which].frequency };
        },
        { retained: 0, transferred: 0 }
      );
    const scenario = sum("current");
    const target = sum("target");
    return {
      deductible: d,
      retained: histRetained,
      transferred: histTransferred,
      scenarioRetained: scenario.retained,
      scenarioTransferred: scenario.transferred,
      targetRetained: target.retained,
      targetTransferred: target.transferred,
    };
  });

  // Increased limit factors, relative to the smallest deductible
  const base = rows[rows.length - 1];
  for (const r of rows) {
    r.ilfScenario = base.scenarioRetained > 0 ? r.scenarioRetained / base.scenarioRetained : 0;
    r.ilfTarget = base.targetRetained > 0 ? r.targetRetained / base.targetRetained : 0;
  }
  return rows;
}
