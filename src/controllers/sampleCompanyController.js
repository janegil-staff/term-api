// src/controllers/sampleCompanyController.js
// Superadmin: create, reset and remove the sample company (same as npm run seed / seed:reset / seed:remove).
// Jobs run in the background and the page polls GET, so slow databases don't hit proxy time-outs.
import { z } from "zod";
import { HttpError } from "../lib/HttpError.js";
import { DEFAULT_COMPANY_NAME, removeSampleCompanies, sampleCompanyStatus, seedSampleCompany } from "../lib/sampleCompany.js";

// One job at a time per API instance; the last result is kept so the page can show it
let job = null; // { action, state: "running" | "done" | "failed", startedAt, finishedAt, error, by }

const enabled = () => process.env.SAMPLE_DATA_ENABLED !== "false";

const createSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
});
const confirmSchema = z.object({
  confirm: z.string().trim().min(1, "Type the company name to confirm"),
});

function ensureEnabled() {
  if (!enabled()) throw new HttpError(404, "Not found", "NOT_FOUND");
}

function ensureIdle() {
  if (job?.state === "running") throw new HttpError(409, "Sample data is already being changed. Wait until it's done.", "BUSY");
}

function audit(req, action, detail = "") {
  console.info(`[sample-data] ${action} by ${req.user.username} (${req.user._id})${detail ? ` — ${detail}` : ""}`);
}

const publicJob = (j) => j && { action: j.action, state: j.state, startedAt: j.startedAt, finishedAt: j.finishedAt, error: j.error, by: j.by };

/** Starts work in the background and answers right away with 202. */
function start(req, res, action, work) {
  job = { action, state: "running", startedAt: new Date(), finishedAt: null, error: null, by: req.user.name };
  const current = job;
  audit(req, `${action} started`);
  work()
    .then(() => {
      current.state = "done";
      audit(req, `${action} finished`);
    })
    .catch((err) => {
      current.state = "failed";
      current.error = err.message;
      console.error(`[sample-data] ${action} failed:`, err);
    })
    .finally(() => {
      current.finishedAt = new Date();
    });
  res.status(202).json({ job: publicJob(current) });
}

async function confirmName(req) {
  const { confirm } = confirmSchema.parse(req.body ?? {});
  const company = await sampleCompanyStatus();
  if (!company) throw new HttpError(404, "There's no sample company", "NOT_FOUND");
  if (confirm.toLowerCase() !== company.name.toLowerCase()) {
    throw new HttpError(400, "The name doesn't match the sample company", "VALIDATION");
  }
  return company;
}

// GET /api/sample-company
export async function getSampleCompany(req, res) {
  ensureEnabled();
  res.json({ company: await sampleCompanyStatus(), job: publicJob(job), defaultName: DEFAULT_COMPANY_NAME });
}

// POST /api/sample-company — npm run seed
export async function createSampleCompany(req, res) {
  ensureEnabled();
  ensureIdle();
  const { name } = createSchema.parse(req.body ?? {});
  if (await sampleCompanyStatus()) throw new HttpError(409, "The sample company already exists. Use Reset to recreate it.", "EXISTS");
  start(req, res, "seed", () => seedSampleCompany({ name, log: () => {} }));
}

// POST /api/sample-company/reset — npm run seed:reset (keeps the name)
export async function resetSampleCompany(req, res) {
  ensureEnabled();
  ensureIdle();
  const company = await confirmName(req);
  start(req, res, "reset", async () => {
    await removeSampleCompanies(() => {});
    await seedSampleCompany({ name: company.name, log: () => {} });
  });
}

// DELETE /api/sample-company — npm run seed:remove
export async function removeSampleCompany(req, res) {
  ensureEnabled();
  ensureIdle();
  await confirmName(req);
  start(req, res, "remove", () => removeSampleCompanies(() => {}));
}
