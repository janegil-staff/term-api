// test/unit/incidentMath.test.js
import assert from "node:assert/strict";
import { test } from "node:test";
import { incidentAmounts } from "../../src/lib/incidentMath.js";

test("claim without insurer: everything is retained", () => {
  assert.deepEqual(incidentAmounts({ type: "claim", paidLoss: 100, lossReserves: 50, retainedLoss: 10 }), {
    incurredLoss: 150, retainedLoss: 150, transferredLoss: 0, gain: 0, net: -150,
  });
});

test("claim with an insurer from the company list: the rest is transferred", () => {
  const a = incidentAmounts({ type: "claim", paidLoss: 100, lossReserves: 50, insurerId: "abc", retainedLoss: 40 });
  assert.equal(a.incurredLoss, 150);
  assert.equal(a.retainedLoss, 40);
  assert.equal(a.transferredLoss, 110);
});

test("claim with an insurer typed before the list existed counts as insured", () => {
  const a = incidentAmounts({ type: "claim", paidLoss: 1000, lossReserves: 0, insurer: "If", retainedLoss: 250 });
  assert.equal(a.transferredLoss, 750);
});

test("retained can't be more than incurred", () => {
  const a = incidentAmounts({ type: "claim", paidLoss: 100, lossReserves: 0, insurerId: "x", retainedLoss: 500 });
  assert.equal(a.retainedLoss, 100);
  assert.equal(a.transferredLoss, 0);
});

test("success has a gain, no loss", () => {
  assert.deepEqual(incidentAmounts({ type: "success", gain: 450, paidLoss: 999 }), {
    incurredLoss: 0, retainedLoss: 0, transferredLoss: 0, gain: 450, net: 450,
  });
});

test("near miss has no amounts", () => {
  assert.equal(incidentAmounts({ type: "near_miss", paidLoss: 999 }).net, 0);
});
