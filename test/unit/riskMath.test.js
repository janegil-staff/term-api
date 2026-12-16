// test/unit/riskMath.test.js
// Expected numbers are from the old TERM app (term.swissnor.com) with its default strategy.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  annualLoss,
  annuityFactor,
  evaluateRecommendation,
  evaluateScenario,
  levelRank,
  riskLevelKey,
} from "../../src/lib/riskMath.js";
import { strategyDefaults } from "../../src/lib/strategyDefaults.js";

const strategy = strategyDefaults();
const close = (actual, expected, tolerance = 1) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `expected ${expected}, got ${actual}`);

describe("risk level from the matrix", () => {
  test("remote × critical is medium-high", () => {
    assert.equal(riskLevelKey(strategy, "remote", "critical"), "medium_high");
  });
  test("unlikely × negligible is no risk", () => {
    assert.equal(riskLevelKey(strategy, "unlikely", "negligible"), "none");
  });
  test("frequent × critical is high", () => {
    assert.equal(riskLevelKey(strategy, "frequent", "critical"), "high");
  });
  test("unknown keys give no level", () => {
    assert.equal(riskLevelKey(strategy, "sometimes", "critical"), null);
    assert.equal(riskLevelKey(strategy, "remote", "huge"), null);
  });
  test("levels are ranked from lowest to highest", () => {
    assert.ok(levelRank(strategy, "high") > levelRank(strategy, "medium"));
    assert.equal(levelRank(strategy, "none"), 0);
    assert.equal(levelRank(strategy, "nope"), -1);
  });
});

describe("expected annual loss = (loss + net income loss) × per year × multiplier", () => {
  const s = { lossEstimate: 1e6, netIncomeLoss: 5e5, probability: "remote", multiplier: 2, severity: "critical" };

  test("yearly, multiplier 2", () => close(evaluateScenario(strategy, s).expectedAnnualLoss, 3e6));
  test("monthly", () => close(evaluateScenario(strategy, { ...s, probability: "occasional" }).expectedAnnualLoss, 36e6));
  test("daily", () => close(evaluateScenario(strategy, { ...s, probability: "frequent" }).expectedAnnualLoss, 1095e6));
  test("every 100 years", () =>
    close(evaluateScenario(strategy, { lossEstimate: 1e6, netIncomeLoss: 0, probability: "unlikely", multiplier: 1, severity: "negligible" }).expectedAnnualLoss, 1e4));
  test("missing multiplier counts as 1", () =>
    close(annualLoss(strategy, { loss: 100, netIncomeLoss: 0, probability: "remote" }), 100));
  test("bad numbers count as 0", () =>
    assert.equal(annualLoss(strategy, { loss: "abc", netIncomeLoss: null, probability: "remote", multiplier: 1 }), 0));
});

describe("tolerance", () => {
  test("medium-high is above the default tolerance (medium-low)", () => {
    assert.equal(evaluateScenario(strategy, { probability: "remote", severity: "critical" }).aboveTolerance, true);
  });
  test("the tolerance level itself is not above it", () => {
    const key = strategy.toleranceLevel;
    const [p, s] = (() => {
      for (const [r, row] of strategy.matrix.entries()) {
        const c = row.indexOf(key);
        if (c >= 0) return [strategy.probabilities[r].key, strategy.severities[c].key];
      }
    })();
    assert.equal(evaluateScenario(strategy, { probability: p, severity: s }).aboveTolerance, false);
  });
});

describe("annuity factor", () => {
  test("5% over 1 year", () => close(annuityFactor(5, 1), 0.952381, 1e-6));
  test("0% is the number of years", () => assert.equal(annuityFactor(0, 5), 5));
  test("0 years is 0", () => assert.equal(annuityFactor(5, 0), 0));
});

describe("recommendation economics (NPV, payback)", () => {
  const base = {
    targetProbability: "frequent", targetMultiplier: 1, targetSeverity: "critical", targetLoss: 0, targetNetIncomeLoss: 0,
    implementationCost: 0, annualOperationCost: 0, lifetimeYears: 1, discountRate: 5,
  };

  test("removing the whole loss for one year", () => {
    const r = evaluateRecommendation(strategy, 1095e6, base);
    close(r.annualBenefit, 1095e6);
    close(r.costWithout, 1042857142);
    close(r.npv, 1042857142);
  });

  test("three years with implementation and operation costs", () => {
    const r = evaluateRecommendation(strategy, 1095e6, {
      ...base, targetLoss: 1e5, implementationCost: 5e7, annualOperationCost: 1e8, lifetimeYears: 3,
    });
    close(r.targetAnnualLoss, 36.5e6);
    close(r.annualBenefit, 958.5e6);
    close(r.costWithout, 2981956592);
    close(r.costWith, 421723356);
    close(r.npv, 2560233236);
    close(r.paybackYears, 0.0522, 0.001);
    assert.equal(r.targetLevel, "high");
  });

  test("no payback when there is no benefit", () => {
    const r = evaluateRecommendation(strategy, 100, { ...base, targetProbability: "remote", targetLoss: 0, annualOperationCost: 500, implementationCost: 1000 });
    assert.ok(r.annualBenefit < 0);
    assert.equal(r.paybackYears, null);
    assert.ok(r.npv < 0);
  });
});
