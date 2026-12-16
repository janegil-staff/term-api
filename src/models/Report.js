// src/models/Report.js
import mongoose from "mongoose";
import { BLOCK_TYPES } from "../lib/reportTemplates.js";

const blockSchema = new mongoose.Schema(
  {
    type: { type: String, enum: BLOCK_TYPES, required: true },
    level: { type: Number, min: 1, max: 3, default: 1 }, // chapters only
    title: { type: String, default: "", maxlength: 300 },
    text: { type: String, default: "", maxlength: 20000 },
    options: { type: mongoose.Schema.Types.Mixed, default: {} }, // filters for live blocks
    pageBreakBefore: { type: Boolean, default: false },
  },
  { _id: true }
);

const reportSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    ref: { type: Number, required: true }, // shown as RP-0001
    title: { type: String, required: true, trim: true, maxlength: 200 },
    subtitle: { type: String, default: "", trim: true, maxlength: 300 },
    template: { type: String, default: "blank" },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    blocks: { type: [blockSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

reportSchema.index({ company: 1, ref: 1 }, { unique: true });

export const Report = mongoose.models.Report || mongoose.model("Report", reportSchema);

export const formatReportRef = (ref) => `RP-${String(ref).padStart(4, "0")}`;

export function toPublicReport(r, { withBlocks = true } = {}) {
  return {
    id: String(r._id),
    ref: r.ref,
    refLabel: formatReportRef(r.ref),
    title: r.title,
    subtitle: r.subtitle,
    template: r.template,
    owner: r.owner ? String(r.owner) : null,
    blockCount: r.blocks.length,
    ...(withBlocks
      ? {
          blocks: r.blocks.map((b) => ({
            id: String(b._id),
            type: b.type,
            level: b.level,
            title: b.title,
            text: b.text,
            options: b.options ?? {},
            pageBreakBefore: b.pageBreakBefore,
          })),
        }
      : {}),
    createdBy: r.createdBy ? String(r.createdBy) : null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
