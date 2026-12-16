// test/unit/financingMath.test.js
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { developmentFactor, lossForecast, lossHistory, targetSituation, trendFactor, ultimateLoss } from "../../src/lib/financingMath.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `expected ${b}, got ${a}`);

const lossFactors = [
  { year: 2024, trendFactor: 1.1, weight: 0.25, developmentFactors: { property: 1.5 } },
  { year: 2025, trendFactor: 1.0, weight: 0.75, developmentFactors: {} },
];
const claims = [
  { type: "claim", dateIncurred: "2024-02-01", exposure: "property", paidLoss: 100, lossReserves: 0 }, // 100 × 1.5 × 1.1 = 165
  { type: "claim", dateIncurred: "2024-06-01", exposure: "credit", paidLoss: 40, lossReserves: 10 }, // 50 × 1 × 1.1 = 55
  { type: "claim", dateIncurred: "2025-03-01", exposure: "property", paidLoss: 200, lossReserves: 100 }, // 300
  { type: "claim", dateIncurred: "2023-01-01", exposure: "property", paidLoss: 7, lossReserves: 0 }, // year not in table → 7
];

describe("factors", () => {
  test("missing years and exposures use 1.0", () => {
    assert.equal(developmentFactor(lossFactors, 2023, "property"), 1);
    assert.equal(developmentFactor(lossFactors, 2024, "credit"), 1);
    assert.equal(trendFactor(lossFactors, 2030), 1);
  });
  test("ultimate loss = incurred × development × trend", () => {
    near(ultimateLoss(lossFactors, claims[0]), 165);
    near(ultimateLoss(lossFactors, claims[1]), 55);
  });
});

describe("loss history", () => {
  const h = lossHistory(claims, lossFactors, 2023, 2025);
  test("one row per year", () => assert.deepEqual(h.map((r) => r.year), [2023, 2024, 2025]));
  test("year outside the table is neutral", () => {
    assert.equal(h[0].ultimate, 7);
    assert.equal(h[0].trendFactor, 1);
  });
  test("2024 adds up both claims", () => {
    assert.equal(h[1].count, 2);
    assert.equal(h[1].incurred, 150);
    near(h[1].ultimate, 220);
    near(h[1].developmentFactor, 220 / (150 * 1.1));
  });
});

describe("deductible forecast", () => {
  const probabilities = [{ key: "yearly", perYear: 1 }, { key: "ten", perYear: 0.1 }];
  const scenarios = [
    {
      lossEstimate: 1000, netIncomeLoss: 0, probability: "yearly", multiplier: 1,
      recommendations: [
        { status: "assigned", targetLoss: 400, targetNetIncomeLoss: 0, targetProbability: "ten", targetMultiplier: 1 },
        { status: "waived", targetLoss: 0, targetProbability: "ten", targetMultiplier: 1 },
      ],
    },
    { lossEstimate: 50, netIncomeLoss: 50, probability: "ten", multiplier: 2, recommendations: [] },
  ];
  const rows = lossForecast({ claims, scenarios, lossFactors, probabilities, from: 2024, to: 2025, deductibles: [100, 1000] });

  test("rows: no limit first, then deductibles from high to low", () => {
    assert.deepEqual(rows.map((r) => r.deductible), [null, 1000, 100]);
  });
  test("no limit: all history retained, weighted 25/75", () => {
    near(rows[0].retained, 0.25 * 220 + 0.75 * 300);
    assert.equal(rows[0].transferred, 0);
  });
  test("deductible 100 splits each claim", () => {
    near(rows[2].retained, 113.75);
    near(rows[2].transferred, 166.25);
  });
  test("scenarios at deductible 100", () => {
    near(rows[2].scenarioRetained, 120);
    near(rows[2].scenarioTransferred, 900);
  });
  test("targets ignore waived recommendations", () => {
    near(rows[2].targetRetained, 30);
    near(rows[2].targetTransferred, 30);
  });
  test("increased limit factor is relative to the smallest deductible", () => {
    near(rows[0].ilfScenario, 1020 / 120);
    assert.equal(rows[2].ilfScenario, 1);
  });
  test("target situation picks the lowest expected loss", () => {
    const t = targetSituation(scenarios[0], (k) => probabilities.find((p) => p.key === k).perYear);
    assert.deepEqual(t, { loss: 400, frequency: 0.1 });
  });
});
