// src/lib/assessmentOptions.js
// Fixed option lists for risk scenarios, as in the old TERM app.
// Keep in sync with term-web/src/lib/assessmentOptions.js.

export const POTENTIAL_EFFECTS = [
  { key: "hazard", label: "Hazard" },
  { key: "speculative", label: "Speculative" },
];

export const RECOMMENDATION_STATUSES = [
  { key: "assigned", label: "Assigned" },
  { key: "waived", label: "Waived" },
  { key: "completed", label: "Completed" },
];

export const RISK_TREATMENTS = [
  { key: "loss_prevention", label: "Loss prevention" },
  { key: "loss_reduction", label: "Loss reduction" },
  { key: "separation", label: "Separation" },
  { key: "duplication", label: "Duplication" },
  { key: "avoidance", label: "Avoidance" },
  { key: "retention", label: "Retention" },
  { key: "insurance", label: "Insurance" },
  { key: "contractual_transfer", label: "Contractual transfer" },
  { key: "diversification", label: "Diversification" },
  { key: "hedging", label: "Hedging" },
  { key: "strategic", label: "Strategic" },
  { key: "operational", label: "Operational" },
  { key: "financial", label: "Financial" },
];

export const keysOf = (list) => list.map((x) => x.key);

export const INCIDENT_TYPES = [
  { key: "claim", label: "Claim" },
  { key: "near_miss", label: "Near miss" },
  { key: "success", label: "Success" },
];

export const INCIDENT_STATUSES = [
  { key: "open", label: "Open" },
  { key: "closed", label: "Closed" },
];
