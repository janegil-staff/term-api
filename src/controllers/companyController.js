// src/controllers/companyController.js
import mongoose from "mongoose";
import { z } from "zod";
import { recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { Company, toPublicCompany } from "../models/Company.js";
import { User } from "../models/User.js";

const companySchema = z.object({
  name: z.string().trim().min(1).max(200),
  maxUsers: z.number().int().min(1).max(10_000),
  active: z.boolean().optional(),
});

async function withUsage(companies) {
  const counts = await User.aggregate([
    { $match: { company: { $in: companies.map((c) => c._id) }, active: true, role: { $ne: "superadmin" }, guest: { $ne: true } } },
    { $group: { _id: "$company", n: { $sum: 1 } } },
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  return companies.map((c) => ({ ...toPublicCompany(c), usersUsed: byId.get(String(c._id)) ?? 0 }));
}

// GET /api/companies
export async function listCompanies(req, res) {
  const companies = await Company.find().sort({ name: 1 });
  res.json({ companies: await withUsage(companies) });
}

// POST /api/companies
export async function createCompany(req, res) {
  const input = companySchema.parse(req.body ?? {});
  const company = await Company.create(input);
  await recordHistory(req, { companyId: company._id, type: "company", after: toPublicCompany(company) });
  res.status(201).json({ company: { ...toPublicCompany(company), usersUsed: 0 } });
}

// PATCH /api/companies/:id
export async function updateCompany(req, res) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Company not found", "NOT_FOUND");
  const input = companySchema.partial().parse(req.body ?? {});
  const company = await Company.findById(id);
  if (!company) throw new HttpError(404, "Company not found", "NOT_FOUND");

  if (input.maxUsers !== undefined) {
    const used = await User.countDocuments({ company: company._id, active: true, role: { $ne: "superadmin" }, guest: { $ne: true } });
    if (input.maxUsers < used) {
      throw new HttpError(409, `${used} users are active — disable some before lowering the limit`, "LICENSE_IN_USE");
    }
  }
  const before = toPublicCompany(company);
  Object.assign(company, input);
  await company.save();
  await recordHistory(req, { companyId: company._id, type: "company", before, after: toPublicCompany(company) });
  const [withCount] = await withUsage([company]);
  res.json({ company: withCount });
}
