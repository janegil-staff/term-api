// src/models/StrategySettings.js
import mongoose from "mongoose";

const keyed = { key: { type: String, required: true }, label: { type: String, required: true, trim: true, maxlength: 60 } };

const riskLevelSchema = new mongoose.Schema(
  {
    ...keyed,
    color: { type: String, required: true, match: /^#[0-9a-f]{6}$/i },
    description: { type: String, default: "", maxlength: 1000 },
  },
  { _id: false }
);

const axisSchema = new mongoose.Schema(
  {
    ...keyed,
    description: { type: String, default: "", maxlength: 500 },
    // Probabilities only: how often per year (e.g. 52 = weekly) and how that reads
    perYear: { type: Number, min: 0, default: undefined },
    frequencyLabel: { type: String, default: undefined, maxlength: 60 },
  },
  { _id: false }
);

const exposureSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    definitions: { type: [String], default: [] }, // one per severity column
  },
  { _id: false }
);

const controlQualitySchema = new mongoose.Schema({ ...keyed, description: { type: String, default: "", maxlength: 1000 } }, { _id: false });

// One document per company — the company's risk appetite and how risk is measured
const strategySettingsSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, unique: true },
    riskLevels: { type: [riskLevelSchema], default: [] }, // ordered lowest → highest
    probabilities: { type: [axisSchema], default: [] }, // matrix rows, most → least likely
    severities: { type: [axisSchema], default: [] }, // matrix columns, least → most severe
    matrix: { type: [[String]], default: [] }, // matrix[row][col] = risk level key
    toleranceLevel: { type: String, required: true },
    exposures: { type: [exposureSchema], default: [] },
    controlQualities: { type: [controlQualitySchema], default: [] }, // weakest → strongest
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export const StrategySettings =
  mongoose.models.StrategySettings || mongoose.model("StrategySettings", strategySettingsSchema);

const plain = (list, fields) => list.map((item) => Object.fromEntries(fields.map((f) => [f, item[f]])));

export function toPublicStrategy(s) {
  return {
    companyId: String(s.company),
    riskLevels: plain(s.riskLevels, ["key", "label", "color", "description"]),
    probabilities: plain(s.probabilities, ["key", "label", "description", "perYear", "frequencyLabel"]),
    severities: plain(s.severities, ["key", "label", "description"]),
    matrix: s.matrix.map((row) => [...row]),
    toleranceLevel: s.toleranceLevel,
    exposures: s.exposures.map((e) => ({ key: e.key, name: e.name, definitions: [...e.definitions] })),
    controlQualities: plain(s.controlQualities, ["key", "label", "description"]),
    updatedAt: s.updatedAt,
  };
}
