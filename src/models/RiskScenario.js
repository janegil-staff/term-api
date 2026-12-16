// src/models/RiskScenario.js
import mongoose from "mongoose";
import { POTENTIAL_EFFECTS, RECOMMENDATION_STATUSES, RISK_TREATMENTS, keysOf } from "../lib/assessmentOptions.js";

const money = { type: Number, min: 0, default: 0 };

const recommendationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    status: { type: String, enum: keysOf(RECOMMENDATION_STATUSES), default: "assigned" },
    treatment: { type: String, enum: keysOf(RISK_TREATMENTS), default: "loss_prevention" },
    targetDate: { type: Date, default: null },
    description: { type: String, default: "", maxlength: 5000 },
    responsible: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    // Expected situation after the recommendation is implemented
    targetProbability: { type: String, required: true },
    targetMultiplier: { type: Number, min: 0, default: 1 },
    targetSeverity: { type: String, required: true },
    targetLoss: money,
    targetNetIncomeLoss: money,
    // Cost of the recommendation
    implementationCost: money,
    annualOperationCost: money,
    lifetimeYears: { type: Number, min: 0, max: 100, default: 1 },
    discountRate: { type: Number, min: 0, max: 100, default: 5 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const riskScenarioSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    ref: { type: Number, required: true }, // running number per company, shown as RS-0001
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    exposure: { type: String, required: true }, // StrategySettings.exposures[].key
    locations: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }], default: [] }, // empty = all locations

    description: { type: String, default: "", maxlength: 5000 },
    causes: { type: String, default: "", maxlength: 5000 },
    currentControl: { type: String, default: "", maxlength: 5000 },
    controlQuality: { type: String, default: null }, // StrategySettings.controlQualities[].key
    impact: { type: String, default: "", maxlength: 5000 },

    potentialEffect: { type: String, enum: keysOf(POTENTIAL_EFFECTS), default: "hazard" },
    lossEstimate: money,
    netIncomeLoss: money,
    probability: { type: String, required: true }, // StrategySettings.probabilities[].key
    multiplier: { type: Number, min: 0, default: 1 },
    severity: { type: String, required: true }, // StrategySettings.severities[].key

    recommendations: { type: [recommendationSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

riskScenarioSchema.index({ company: 1, ref: 1 }, { unique: true });

export const RiskScenario = mongoose.models.RiskScenario || mongoose.model("RiskScenario", riskScenarioSchema);

const idOf = (v) => (v ? String(v._id ?? v) : null);
const dateOnly = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

export function formatRef(ref) {
  return `RS-${String(ref).padStart(4, "0")}`;
}

export function toPublicScenario(s) {
  return {
    id: String(s._id),
    ref: s.ref,
    refLabel: formatRef(s.ref),
    owner: idOf(s.owner),
    exposure: s.exposure,
    locations: (s.locations ?? []).map(String),
    description: s.description,
    causes: s.causes,
    currentControl: s.currentControl,
    controlQuality: s.controlQuality,
    impact: s.impact,
    potentialEffect: s.potentialEffect,
    lossEstimate: s.lossEstimate,
    netIncomeLoss: s.netIncomeLoss,
    probability: s.probability,
    multiplier: s.multiplier,
    severity: s.severity,
    recommendations: s.recommendations.map((r) => ({
      id: String(r._id),
      name: r.name,
      status: r.status,
      treatment: r.treatment,
      targetDate: dateOnly(r.targetDate),
      description: r.description,
      responsible: idOf(r.responsible),
      targetProbability: r.targetProbability,
      targetMultiplier: r.targetMultiplier,
      targetSeverity: r.targetSeverity,
      targetLoss: r.targetLoss,
      targetNetIncomeLoss: r.targetNetIncomeLoss,
      implementationCost: r.implementationCost,
      annualOperationCost: r.annualOperationCost,
      lifetimeYears: r.lifetimeYears,
      discountRate: r.discountRate,
      completedAt: r.completedAt,
    })),
    createdBy: idOf(s.createdBy),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}
