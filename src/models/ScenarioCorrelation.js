// src/models/ScenarioCorrelation.js
import mongoose from "mongoose";

// "If A happens, B happens too with probability aToB" — and the other way round
const scenarioCorrelationSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    scenarioA: { type: mongoose.Schema.Types.ObjectId, ref: "RiskScenario", required: true },
    scenarioB: { type: mongoose.Schema.Types.ObjectId, ref: "RiskScenario", required: true },
    aToB: { type: Number, min: 0, max: 1, default: 0 },
    bToA: { type: Number, min: 0, max: 1, default: 0 },
    description: { type: String, default: "", maxlength: 5000 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export const ScenarioCorrelation =
  mongoose.models.ScenarioCorrelation || mongoose.model("ScenarioCorrelation", scenarioCorrelationSchema);

export function toPublicCorrelation(c) {
  return {
    id: String(c._id),
    name: c.name,
    scenarioA: String(c.scenarioA),
    scenarioB: String(c.scenarioB),
    aToB: c.aToB,
    bToA: c.bToA,
    description: c.description,
    createdBy: c.createdBy ? String(c.createdBy) : null,
  };
}
