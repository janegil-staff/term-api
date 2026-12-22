// src/controllers/reportController.js
import mongoose from "mongoose";
import { z } from "zod";
import { resolveCompanyId } from "../lib/companyScope.js";
import { recordHistory } from "../lib/history.js";
import { HttpError } from "../lib/HttpError.js";
import { BLOCK_TYPES, CHARTS, REPORT_TEMPLATES, templateBlocks } from "../lib/reportTemplates.js";
import { hasRole } from "../lib/roles.js";
import { createNumbered } from "../lib/sequence.js";
import { Report, formatReportRef, toPublicReport } from "../models/Report.js";
import { User } from "../models/User.js";

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");
const key = z.string().max(60).nullable().optional();

// Live-block filters: only known keys with simple values are kept
const optionsSchema = z
  .object({
    chart: z.enum(CHARTS).optional(),
    exposure: key,
    minLevel: key,
    status: key,
    type: key,
  })
  .strip()
  .default({});

const blockSchema = z.object({
  type: z.enum(BLOCK_TYPES),
  level: z.coerce.number().int().min(1).max(3).default(1),
  title: z.string().max(300).default(""),
  text: z.string().max(20000).default(""),
  options: optionsSchema,
  pageBreakBefore: z.boolean().default(false),
});

const createSchema = z.object({
  title: z.string().trim().min(1, "Give the report a title").max(200),
  subtitle: z.string().trim().max(300).default(""),
  template: z.enum(Object.keys(REPORT_TEMPLATES)).default("blank"),
});

const updateSchema = z.object({
  title: z.string().trim().min(1, "Give the report a title").max(200),
  subtitle: z.string().trim().max(300).default(""),
  owner: objectId.nullable().optional(),
  blocks: z.array(blockSchema).max(300, "At most 300 elements per report"),
});

const canDelete = (user, r) => hasRole(user.role, "admin") || (r?.createdBy && String(r.createdBy) === String(user._id));
const send = (req, res, r, status = 200) => res.status(status).json({ report: { ...toPublicReport(r), canDelete: Boolean(canDelete(req.user, r)) } });

async function findReport(req, companyId) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Report not found", "NOT_FOUND");
  const report = await Report.findOne({ _id: id, company: companyId });
  if (!report) throw new HttpError(404, "Report not found", "NOT_FOUND");
  return report;
}

// GET /api/reports — list without the report contents
export async function listReports(req, res) {
  const companyId = await resolveCompanyId(req);
  const [reports, users] = await Promise.all([
    Report.find({ company: companyId }).sort({ ref: -1 }),
    User.find({ company: companyId, role: { $ne: "superadmin" }, guest: { $ne: true } }).select("name active").sort({ name: 1 }),
  ]);
  res.json({
    reports: reports.map((r) => ({ ...toPublicReport(r, { withBlocks: false }), canDelete: Boolean(canDelete(req.user, r)) })),
    templates: Object.entries(REPORT_TEMPLATES).map(([key, t]) => ({ key, name: t.name })),
    people: users.map((u) => ({ id: String(u._id), name: u.name, active: u.active })),
    canEdit: hasRole(req.user.role, "user"),
  });
}

// GET /api/reports/:id
export async function getReport(req, res) {
  const companyId = await resolveCompanyId(req);
  const report = await findReport(req, companyId);
  const users = await User.find({ company: companyId, role: { $ne: "superadmin" }, guest: { $ne: true } }).select("name active").sort({ name: 1 });
  res.json({
    report: { ...toPublicReport(report), canDelete: Boolean(canDelete(req.user, report)) },
    people: users.map((u) => ({ id: String(u._id), name: u.name, active: u.active })),
    canEdit: hasRole(req.user.role, "user"),
  });
}

// POST /api/reports — new report from a template
export async function createReport(req, res) {
  const input = createSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const report = await createNumbered(Report, {
    company: companyId,
    title: input.title,
    subtitle: input.subtitle || (input.template !== "blank" ? REPORT_TEMPLATES[input.template].name : ""),
    template: input.template,
    owner: req.user.role === "superadmin" ? null : req.user._id,
    blocks: templateBlocks(input.template),
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await recordHistory(req, { companyId, type: "report", after: toPublicReport(report) });
  send(req, res, report, 201);
}

// PUT /api/reports/:id — saves title, owner and all blocks
export async function updateReport(req, res) {
  const input = updateSchema.parse(req.body ?? {});
  const companyId = await resolveCompanyId(req);
  const report = await findReport(req, companyId);
  if (input.owner && !(await User.countDocuments({ _id: input.owner, company: companyId, guest: { $ne: true } }))) {
    throw new HttpError(400, "The owner must belong to the company", "VALIDATION");
  }
  const before = toPublicReport(report);
  report.set({ ...input, owner: input.owner ?? null, updatedBy: req.user._id });
  await report.save();
  await recordHistory(req, { companyId, type: "report", before, after: toPublicReport(report) });
  send(req, res, report);
}

// POST /api/reports/:id/duplicate
export async function duplicateReport(req, res) {
  const companyId = await resolveCompanyId(req);
  const source = await findReport(req, companyId);
  const copy = await createNumbered(Report, {
    company: companyId,
    title: `${source.title} (copy)`.slice(0, 200),
    subtitle: source.subtitle,
    template: source.template,
    owner: source.owner,
    blocks: source.blocks.map(({ type, level, title, text, options, pageBreakBefore }) => ({ type, level, title, text, options, pageBreakBefore })),
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await recordHistory(req, { companyId, type: "report", after: toPublicReport(copy), note: `Copied from ${formatReportRef(source.ref)}` });
  send(req, res, copy, 201);
}

// DELETE /api/reports/:id
export async function deleteReport(req, res) {
  const companyId = await resolveCompanyId(req);
  const report = await findReport(req, companyId);
  if (!canDelete(req.user, report)) throw new HttpError(403, "Only admins or the person who created it can delete this report", "FORBIDDEN");
  await report.deleteOne();
  await recordHistory(req, { companyId, type: "report", before: toPublicReport(report) });
  res.json({ ok: true });
}
