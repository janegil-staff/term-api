// src/lib/companyStructure.js
import mongoose from "mongoose";
import { GeoZone, STRUCTURE_MODELS, toPublic } from "../models/CompanyStructure.js";
import { DEFAULT_GEO_ZONES } from "./countries.js";
import { HttpError } from "./HttpError.js";

/** Everything the location pickers and filters need, for one company. Seeds default geo zones once. */
export async function loadStructure(companyId) {
  if (!(await GeoZone.exists({ company: companyId }))) {
    try {
      await Promise.all(DEFAULT_GEO_ZONES.map((z) => GeoZone.create({ ...z, company: companyId })));
    } catch (err) {
      if (err?.code !== 11000) throw err; // another request seeded them first
    }
  }
  const entries = await Promise.all(
    Object.entries(STRUCTURE_MODELS).map(async ([key, Model]) => {
      const docs = await Model.find({ company: companyId }).sort({ name: 1 });
      return [key, docs.map(toPublic[key])];
    })
  );
  return Object.fromEntries(entries);
}

/** Validates a list of location ids against the company; returns unique ObjectIds. Empty = all locations. */
export async function checkLocations(ids, companyId) {
  const unique = [...new Set((ids ?? []).map(String))];
  if (!unique.length) return [];
  if (unique.some((x) => !mongoose.isValidObjectId(x))) throw new HttpError(400, "Unknown location", "VALIDATION");
  const found = await STRUCTURE_MODELS.locations.countDocuments({ _id: { $in: unique }, company: companyId });
  if (found !== unique.length) throw new HttpError(400, "Locations must belong to the company", "VALIDATION");
  return unique;
}
