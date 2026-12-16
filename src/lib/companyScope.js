// src/lib/companyScope.js
import mongoose from "mongoose";
import { companyIdOf } from "../middleware/auth.js";
import { Company } from "../models/Company.js";
import { HttpError } from "./HttpError.js";

/** Superadmins pick a company with ?company=<id>; everyone else works in their own company. */
export async function resolveCompanyId(req) {
  if (req.user.role !== "superadmin") return companyIdOf(req.user);

  const id = req.query.company;
  if (!id) throw new HttpError(400, "Choose a company first", "COMPANY_REQUIRED");
  if (!mongoose.isValidObjectId(id) || !(await Company.exists({ _id: id }))) {
    throw new HttpError(404, "Company not found", "NOT_FOUND");
  }
  return String(id);
}
