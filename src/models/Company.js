// src/models/Company.js
import mongoose from "mongoose";

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    // Number of user licenses (superadmins don't count against it)
    maxUsers: { type: Number, required: true, min: 1, default: 5 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

companySchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

export const Company = mongoose.models.Company || mongoose.model("Company", companySchema);

export function toPublicCompany(c) {
  return {
    id: String(c._id),
    name: c.name,
    maxUsers: c.maxUsers,
    active: c.active,
    createdAt: c.createdAt,
  };
}
