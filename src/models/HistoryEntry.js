// src/models/HistoryEntry.js
// One line in the company's change history: who changed what, and when.
// Entries are only ever added. Names and values are stored as they read at the time, so the
// history stays correct after a user, location or exposure is renamed or deleted.
import mongoose from "mongoose";
import { ROLES } from "../lib/roles.js";

/** The modules a change can belong to. "users" is only shown to admins. */
export const HISTORY_AREAS = ["scenarios", "incidents", "strategy", "financing", "analytics", "reports", "company", "users"];
export const ADMIN_AREAS = ["users"];
export const HISTORY_ACTIONS = ["created", "updated", "deleted"];

const changeSchema = new mongoose.Schema(
  {
    label: { type: String, required: true }, // e.g. "Probability" or "Recommendation “Sprinklers” › Status"
    before: { type: String, default: null }, // null = there was nothing before
    after: { type: String, default: null }, // null = there is nothing now
  },
  { _id: false }
);

const historyEntrySchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
  at: { type: Date, required: true, default: Date.now },
  actor: {
    id: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    name: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true },
  },
  area: { type: String, enum: HISTORY_AREAS, required: true },
  action: { type: String, enum: HISTORY_ACTIONS, required: true },
  type: { type: String, required: true }, // what kind of record, e.g. "scenario"
  entityId: { type: String, required: true }, // the record's id, or e.g. "strategy:Risk matrix" for settings
  ref: { type: String, default: null }, // e.g. RS-0001
  title: { type: String, default: "" },
  note: { type: String, default: "" },
  changes: { type: [changeSchema], default: [] },
  moreChanges: { type: Number, default: 0 }, // how many were left out of `changes`
});

historyEntrySchema.index({ company: 1, at: -1, _id: -1 });
historyEntrySchema.index({ company: 1, entityId: 1, at: -1 });

export const HistoryEntry = mongoose.models.HistoryEntry || mongoose.model("HistoryEntry", historyEntrySchema);

export function toPublicHistoryEntry(e) {
  return {
    id: String(e._id),
    at: e.at,
    actor: { id: e.actor.id ? String(e.actor.id) : null, name: e.actor.name, role: e.actor.role },
    area: e.area,
    action: e.action,
    type: e.type,
    entityId: e.entityId,
    ref: e.ref,
    title: e.title,
    note: e.note,
    changes: e.changes.map((c) => ({ label: c.label, before: c.before, after: c.after })),
    moreChanges: e.moreChanges,
  };
}
