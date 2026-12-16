// src/models/Company.js
import mongoose from "mongoose";

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    // Number of user licenses (superadmins don't count against it)
    maxUsers: { type: Number, required: true, min: 1, default: 5 },
    active: { type: Boolean, default: true },
    // Created by the seed script or Admin → Sample data; only these can be removed that way
    sample: { type: Boolean, default: false },
    currency: { type: String, default: "NOK", trim: true, uppercase: true, maxlength: 10 },
    // Each currency change converts all stored amounts with the rate (1 old = rate new)
    currencyHistory: {
      type: [
        new mongoose.Schema(
          {
            from: String,
            to: String,
            rate: Number,
            changedAt: { type: Date, default: Date.now },
            changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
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
    currency: c.currency ?? "NOK",
    sample: Boolean(c.sample),
    createdAt: c.createdAt,
  };
}
