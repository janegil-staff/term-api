// src/lib/incidentMath.js
// Incident amounts, matching the old TERM app.
// Copy kept in term-web/src/lib/incidentMath.js for live previews.

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Claims: incurred = paid + reserves. Without an insurer the whole loss is retained;
 * with one, the retained part is entered and the rest is transferred.
 * Successes have a gain; near misses have no amounts.
 */
export function incidentAmounts(i) {
  if (i.type === "success") {
    return { incurredLoss: 0, retainedLoss: 0, transferredLoss: 0, gain: num(i.gain), net: num(i.gain) };
  }
  if (i.type !== "claim") {
    return { incurredLoss: 0, retainedLoss: 0, transferredLoss: 0, gain: 0, net: 0 };
  }
  const incurredLoss = num(i.paidLoss) + num(i.lossReserves);
  const insured = Boolean(i.insurerId || i.insurer);
  const retainedLoss = insured ? Math.min(num(i.retainedLoss), incurredLoss) : incurredLoss;
  return { incurredLoss, retainedLoss, transferredLoss: incurredLoss - retainedLoss, gain: 0, net: -incurredLoss };
}
