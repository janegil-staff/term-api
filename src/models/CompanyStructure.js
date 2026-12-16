// src/models/CompanyStructure.js
// The company's own structure: locations, business units, geo zones, projects and insurers.
import mongoose from "mongoose";

const ref = (model) => ({ type: mongoose.Schema.Types.ObjectId, ref: model });
const base = {
  company: { ...ref("Company"), required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 200 },
};
const opts = { timestamps: true };

const sicSchema = new mongoose.Schema(
  { code: { type: String, required: true, trim: true, maxlength: 10 }, description: { type: String, default: "", trim: true, maxlength: 200 } },
  { _id: false }
);

const locationSchema = new mongoose.Schema(
  {
    ...base,
    country: { type: String, default: null }, // ISO 3166-1 alpha-2
    businessUnit: { ...ref("BusinessUnit"), default: null },
    annualRevenue: { type: Number, min: 0, default: 0 },
    grossProfit: { type: Number, min: 0, default: 0 }, // annual
    sicCodes: { type: [sicSchema], default: [] },
  },
  opts
);

const businessUnitSchema = new mongoose.Schema({ ...base, description: { type: String, default: "", maxlength: 2000 } }, opts);
const geoZoneSchema = new mongoose.Schema({ ...base, countries: { type: [String], default: [] } }, opts);
const projectSchema = new mongoose.Schema(
  { ...base, description: { type: String, default: "", maxlength: 2000 }, locations: { type: [ref("Location")], default: [] } },
  opts
);
const insurerSchema = new mongoose.Schema({ ...base, description: { type: String, default: "", maxlength: 2000 } }, opts);

for (const s of [locationSchema, businessUnitSchema, geoZoneSchema, projectSchema, insurerSchema]) {
  s.index({ company: 1, name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });
}

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
export const Location = model("Location", locationSchema);
export const BusinessUnit = model("BusinessUnit", businessUnitSchema);
export const GeoZone = model("GeoZone", geoZoneSchema);
export const Project = model("Project", projectSchema);
export const Insurer = model("Insurer", insurerSchema);

const id = (v) => (v ? String(v._id ?? v) : null);

export const toPublic = {
  locations: (l) => ({
    id: String(l._id),
    name: l.name,
    country: l.country,
    businessUnit: id(l.businessUnit),
    annualRevenue: l.annualRevenue,
    grossProfit: l.grossProfit,
    sicCodes: l.sicCodes.map((s) => ({ code: s.code, description: s.description })),
  }),
  businessUnits: (b) => ({ id: String(b._id), name: b.name, description: b.description }),
  geoZones: (g) => ({ id: String(g._id), name: g.name, countries: [...g.countries] }),
  projects: (p) => ({ id: String(p._id), name: p.name, description: p.description, locations: p.locations.map(String) }),
  insurers: (i) => ({ id: String(i._id), name: i.name, description: i.description }),
};

export const STRUCTURE_MODELS = { locations: Location, businessUnits: BusinessUnit, geoZones: GeoZone, projects: Project, insurers: Insurer };
