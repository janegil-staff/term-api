// test/unit/biaMath.test.js
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { biaResults, MAX_MONTHS, monthlyBasis, monthlyImpact } from "../../src/lib/biaMath.js";

const factors = [
  { name: "Closed", beginMonth: 0, endMonth: 2, reducedLevel: 100, extraCost: 0 },
  { name: "Temporary premises", beginMonth: 1, endMonth: 6, reducedLevel: 40, extraCost: 600_000 },
];

describe("monthly impact", () => {
  test("overlapping factors use the largest reduction, not the sum", () => {
    const m = monthlyImpact(factors);
    assert.equal(m.length, MAX_MONTHS);
    assert.deepEqual(m.slice(0, 7), [1, 1, 0.4, 0.4, 0.4, 0.4, 0]);
  });
  test("months and levels are kept inside their limits", () => {
    const m = monthlyImpact([{ beginMonth: -3, endMonth: 99, reducedLevel: 150 }]);
    assert.equal(m.length, MAX_MONTHS);
    assert.ok(m.every((x) => x === 1));
  });
  test("no factors means no impact", () => assert.ok(monthlyImpact(undefined).every((x) => x === 0)));
});

describe("BI loss", () => {
  test("lost gross profit + extra costs", () => {
    const r = biaResults({ monthlyGrossProfit: 1_200_000, factors });
    // 2 months × 100% × 1.2M + 4 months × 40% × 1.2M
    assert.equal(r.lostGrossProfit, 2_400_000 + 1_920_000);
    assert.equal(r.extraCost, 600_000);
    assert.equal(r.biLoss, 4_920_000);
    assert.equal(r.periodMonths, 6);
    assert.equal(r.basisSource, "manual");
  });
  test("timeline buckets are averages", () => {
    const r = biaResults({ monthlyGrossProfit: 1, factors });
    assert.equal(r.buckets[0].impact, 1); // month 0–1
    assert.equal(r.buckets[2].impact, 0.4); // month 2–3
    assert.ok(Math.abs(r.buckets[3].impact - 0.4) < 1e-9); // months 3–6
    assert.equal(r.buckets[4].impact, 0); // months 6–9
  });
});

describe("gross profit basis", () => {
  const locations = [
    { id: "bergen", grossProfit: 14_400_000 },
    { id: "oslo", grossProfit: 24_000_000 },
  ];
  test("from the chosen locations: annual ÷ 12", () => {
    assert.deepEqual(monthlyBasis({ locations: ["bergen"], monthlyGrossProfit: 5 }, locations), { source: "locations", amount: 1_200_000 });
    assert.equal(monthlyBasis({ locations: ["bergen", "oslo"] }, locations).amount, 3_200_000);
  });
  test("typed amount when no locations are chosen", () => {
    assert.deepEqual(monthlyBasis({ locations: [], monthlyGrossProfit: 500 }, locations), { source: "manual", amount: 500 });
  });
  test("a deleted location counts as 0", () => {
    assert.equal(monthlyBasis({ locations: ["gone"] }, locations).amount, 0);
  });
  test("BI loss uses the locations' figure", () => {
    const r = biaResults({ locations: ["bergen"], monthlyGrossProfit: 1, factors: [{ beginMonth: 0, endMonth: 1, reducedLevel: 100 }] }, locations);
    assert.equal(r.biLoss, 1_200_000);
  });
});
