// src/models/Incident.js
import mongoose from "mongoose";
import { INCIDENT_STATUSES, INCIDENT_TYPES, keysOf } from "../lib/assessmentOptions.js";
import { incidentAmounts } from "../lib/incidentMath.js";

const money = { type: Number, min: 0, default: 0 };

const incidentSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    ref: { type: Number, required: true }, // running number per company, shown as IN-0001
    reference: { type: String, default: "", trim: true, maxlength: 100 }, // e.g. the insurer's claim number
    type: { type: String, enum: keysOf(INCIDENT_TYPES), default: "claim" },
    status: { type: String, enum: keysOf(INCIDENT_STATUSES), default: "open" },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    dateIncurred: { type: Date, required: true },
    dateReported: { type: Date, required: true },
    exposure: { type: String, default: null }, // StrategySettings.exposures[].key
    scenario: { type: mongoose.Schema.Types.ObjectId, ref: "RiskScenario", default: null, index: true },
    locations: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }], default: [] }, // empty = all locations

    description: { type: String, default: "", maxlength: 5000 },
    causes: { type: String, default: "", maxlength: 5000 },
    controlSystems: { type: String, default: "", maxlength: 5000 },
    controlQuality: { type: String, default: null }, // StrategySettings.controlQualities[].key
    consequence: { type: String, default: "", maxlength: 5000 },

    // Claims
    paidLoss: money,
    lossReserves: money,
    insurerId: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", default: null }, // from Company → Insurers
    insurer: { type: String, default: "", trim: true, maxlength: 200 }, // typed name (before the insurer list existed)
    retainedLoss: money, // only used when there is an insurer
    // Successes
    gain: money,

    closedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

incidentSchema.index({ company: 1, ref: 1 }, { unique: true });

export const Incident = mongoose.models.Incident || mongoose.model("Incident", incidentSchema);

const idOf = (v) => (v ? String(v._id ?? v) : null);
const dateOnly = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

export const formatIncidentRef = (ref) => `IN-${String(ref).padStart(4, "0")}`;

export function toPublicIncident(i) {
  const base = {
    id: String(i._id),
    ref: i.ref,
    refLabel: formatIncidentRef(i.ref),
    reference: i.reference,
    type: i.type,
    status: i.type === "claim" ? i.status : null,
    owner: idOf(i.owner),
    dateIncurred: dateOnly(i.dateIncurred),
    dateReported: dateOnly(i.dateReported),
    year: i.dateIncurred ? new Date(i.dateIncurred).getUTCFullYear() : null,
    exposure: i.exposure,
    scenario: idOf(i.scenario),
    locations: (i.locations ?? []).map(String),
    description: i.description,
    causes: i.causes,
    controlSystems: i.controlSystems,
    controlQuality: i.controlQuality,
    consequence: i.consequence,
    paidLoss: i.paidLoss,
    lossReserves: i.lossReserves,
    insurerId: idOf(i.insurerId),
    insurer: i.insurer,
    gain: i.gain,
    closedAt: i.closedAt,
    createdBy: idOf(i.createdBy),
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  };
  return { ...base, ...incidentAmounts(i) };
}
