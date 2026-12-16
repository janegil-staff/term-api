// src/models/BusinessImpact.js
import mongoose from "mongoose";
import { biaResults } from "../lib/biaMath.js";

const factorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    beginMonth: { type: Number, min: 0, max: 36, default: 0 },
    endMonth: { type: Number, min: 0, max: 36, default: 3 },
    reducedLevel: { type: Number, min: 0, max: 100, default: 50 }, // % of the business lost while the factor lasts
    extraCost: { type: Number, min: 0, default: 0 }, // one-off cost, NOK
  },
  { _id: false }
);

const businessImpactSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    ref: { type: Number, required: true }, // shown as BI-0001
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    exposure: { type: String, required: true },
    locations: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }], default: [] }, // empty = typed basis
    description: { type: String, default: "", maxlength: 5000 },
    // Used when no locations are chosen; otherwise the locations' gross profit is used
    monthlyGrossProfit: { type: Number, min: 0, default: 0 },
    factors: { type: [factorSchema], default: [] },
    scenario: { type: mongoose.Schema.Types.ObjectId, ref: "RiskScenario", default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

businessImpactSchema.index({ company: 1, ref: 1 }, { unique: true });

export const BusinessImpact = mongoose.models.BusinessImpact || mongoose.model("BusinessImpact", businessImpactSchema);

export const formatBiaRef = (ref) => `BI-${String(ref).padStart(4, "0")}`;

/** `locations` = the company's public location list, used for the gross profit basis. */
export function toPublicBia(b, locations = []) {
  const base = {
    id: String(b._id),
    ref: b.ref,
    refLabel: formatBiaRef(b.ref),
    owner: b.owner ? String(b.owner) : null,
    exposure: b.exposure,
    locations: (b.locations ?? []).map(String),
    description: b.description,
    monthlyGrossProfit: b.monthlyGrossProfit,
    factors: b.factors.map((f) => ({ name: f.name, beginMonth: f.beginMonth, endMonth: f.endMonth, reducedLevel: f.reducedLevel, extraCost: f.extraCost })),
    scenario: b.scenario ? String(b.scenario) : null,
    createdBy: b.createdBy ? String(b.createdBy) : null,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  };
  return { ...base, ...biaResults(base, locations) };
}
