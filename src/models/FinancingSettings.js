// src/models/FinancingSettings.js
import mongoose from "mongoose";

const lossFactorSchema = new mongoose.Schema(
  {
    year: { type: Number, required: true, min: 1900, max: 2200 },
    trendFactor: { type: Number, min: 0, max: 100, default: 1 }, // brings an old year's losses to today's level
    weight: { type: Number, min: 0, max: 1, default: 0 }, // how much the year counts in the expected annual loss
    // Loss development factor per risk exposure key; missing = 1.0
    developmentFactors: { type: Map, of: Number, default: () => new Map() },
  },
  { _id: false }
);

// One document per company
const financingSettingsSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, unique: true },
    deductibles: { type: [Number], default: () => [1_000_000, 100_000, 10_000] }, // per claim, NOK
    lossFactors: { type: [lossFactorSchema], default: () => defaultLossFactors() },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export const FinancingSettings =
  mongoose.models.FinancingSettings || mongoose.model("FinancingSettings", financingSettingsSchema);

/** The last ten years with neutral factors and equal weights. */
export function defaultLossFactors(thisYear = new Date().getUTCFullYear()) {
  return Array.from({ length: 10 }, (_, i) => ({ year: thisYear - 9 + i, trendFactor: 1, weight: 0.1, developmentFactors: {} }));
}

const plainMap = (m) => (m instanceof Map ? Object.fromEntries(m) : { ...(m ?? {}) });

export function toPublicFinancing(s) {
  return {
    deductibles: [...s.deductibles],
    lossFactors: s.lossFactors
      .map((f) => ({ year: f.year, trendFactor: f.trendFactor, weight: f.weight, developmentFactors: plainMap(f.developmentFactors) }))
      .sort((a, b) => a.year - b.year),
    updatedAt: s.updatedAt,
  };
}
