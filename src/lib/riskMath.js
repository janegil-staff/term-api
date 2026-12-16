// src/lib/riskMath.js
// Risk and recommendation calculations, matching the old TERM app.
// Keep in sync with term-web/src/lib/riskMath.js (used there for live previews).
//
// `strategy` is the public Strategy shape: { probabilities, severities, matrix, riskLevels, toleranceLevel }.

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Risk level key for a probability × severity pair, from the company's risk matrix. */
export function riskLevelKey(strategy, probabilityKey, severityKey) {
  const r = strategy.probabilities.findIndex((p) => p.key === probabilityKey);
  const c = strategy.severities.findIndex((s) => s.key === severityKey);
  if (r < 0 || c < 0) return null;
  return strategy.matrix[r]?.[c] ?? null;
}

/** Position of a level from lowest (0) to highest; -1 if unknown. */
export function levelRank(strategy, levelKey) {
  return strategy.riskLevels.findIndex((l) => l.key === levelKey);
}

export function perYear(strategy, probabilityKey) {
  return num(strategy.probabilities.find((p) => p.key === probabilityKey)?.perYear);
}

/** (loss + net income loss) × occurrences per year × multiplier */
export function annualLoss(strategy, { loss, netIncomeLoss, probability, multiplier }) {
  return (num(loss) + num(netIncomeLoss)) * perYear(strategy, probability) * num(multiplier ?? 1);
}

/** Present value of 1 per year over `years` at `ratePct` percent. */
export function annuityFactor(ratePct, years) {
  const r = num(ratePct) / 100;
  const n = num(years);
  if (n <= 0) return 0;
  if (r === 0) return n;
  return (1 - (1 + r) ** -n) / r;
}

export function evaluateScenario(strategy, s) {
  const level = riskLevelKey(strategy, s.probability, s.severity);
  return {
    currentLevel: level,
    expectedAnnualLoss: annualLoss(strategy, {
      loss: s.lossEstimate,
      netIncomeLoss: s.netIncomeLoss,
      probability: s.probability,
      multiplier: s.multiplier,
    }),
    aboveTolerance: levelRank(strategy, level) > levelRank(strategy, strategy.toleranceLevel),
  };
}

/**
 * Economics of a recommendation for a scenario with the given expected annual loss.
 *  - annual benefit = scenario EAL − target annual loss − annual operation cost
 *  - cost of risk without = EAL × annuity factor
 *  - cost of risk with    = (target annual loss + operation cost) × annuity factor + implementation cost
 *  - NPV = without − with; payback = implementation cost ÷ annual benefit
 */
export function evaluateRecommendation(strategy, scenarioEal, rec) {
  const targetAnnualLoss = annualLoss(strategy, {
    loss: rec.targetLoss,
    netIncomeLoss: rec.targetNetIncomeLoss,
    probability: rec.targetProbability,
    multiplier: rec.targetMultiplier,
  });
  const af = annuityFactor(rec.discountRate, rec.lifetimeYears);
  const operation = num(rec.annualOperationCost);
  const implementation = num(rec.implementationCost);
  const annualBenefit = num(scenarioEal) - targetAnnualLoss - operation;
  const costWithout = num(scenarioEal) * af;
  const costWith = (targetAnnualLoss + operation) * af + implementation;

  return {
    targetLevel: riskLevelKey(strategy, rec.targetProbability, rec.targetSeverity),
    targetAnnualLoss,
    annualBenefit,
    costWithout,
    costWith,
    npv: costWithout - costWith,
    paybackYears: annualBenefit > 0 ? implementation / annualBenefit : null,
  };
}
