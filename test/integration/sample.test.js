// test/integration/sample.test.js
// Sample data: created through the same controllers as real input; real companies are never touched.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { eventually, PASSWORD, startApi } from "../helpers/api.js";
import { removeSampleCompanies, seedSampleCompany } from "../../src/lib/sampleCompany.js";
import * as data from "../../src/lib/sampleData.js";
import { Company } from "../../src/models/Company.js";
import { HistoryEntry } from "../../src/models/HistoryEntry.js";
import { RiskScenario } from "../../src/models/RiskScenario.js";
import { User } from "../../src/models/User.js";

let t, real, realAdmin, realScenario;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(async () => {
  await t.reset();
  real = await t.company({ name: "Real Customer AS" });
  realAdmin = await t.user({ role: "admin", company: real });
  const api = await t.as(realAdmin);
  realScenario = (await api.post("/api/scenarios").send({ exposure: "property", probability: "remote", severity: "critical", lossEstimate: 1000 }).expect(201)).body.scenario;
});
afterEach(() => delete process.env.SAMPLE_DATA_ENABLED);

const quiet = () => {};

describe("seed (npm run seed)", () => {
  test("creates a sample company with data in every module", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    assert.equal(company.sample, true);
    const admin = await User.findOne({ company: company._id, role: "admin" });
    const api = await t.as(admin);
    assert.equal((await api.get("/api/scenarios").expect(200)).body.scenarios.length, 15);
    assert.equal((await api.get("/api/incidents").expect(200)).body.incidents.length, 17);
    const analytics = (await api.get("/api/analytics").expect(200)).body;
    assert.equal(analytics.bias.length, 3);
    assert.equal(analytics.correlations.length, 4);
    assert.equal((await api.get("/api/reports").expect(200)).body.reports.length, 3);
    const financing = (await api.get("/api/financing").expect(200)).body.financing;
    assert.equal(financing.deductibles.length, 5);
    assert.equal(financing.lossFactors.length, 10);
    const setup = (await api.get("/api/company").expect(200)).body.structure;
    assert.deepEqual([setup.locations.length, setup.businessUnits.length, setup.projects.length, setup.insurers.length], [5, 3, 2, 3]);
  });

  test("has a year of history by several people, in an order that makes sense", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    const entries = await HistoryEntry.find({ company: company._id }).sort({ at: 1, _id: 1 }).lean();
    assert.ok(entries.length > 80);
    assert.deepEqual([...new Set(entries.map((e) => e.actor.name))].sort(), ["Ingrid Solberg", "Kari Nordmann", "Ola Hansen", "TERM administrator"]);
    assert.ok(entries.at(-1).at < new Date());
    assert.ok(new Date() - entries[0].at > 365 * 86_400_000);

    const records = new Map();
    const joined = new Set(["TERM administrator"]);
    for (const e of entries) {
      assert.ok(joined.has(e.actor.name), `${e.actor.name} changed something before joining`);
      if (e.type === "user") joined.add(e.title);
      if (["strategy", "financing"].includes(e.type)) continue;
      const seen = records.get(e.entityId) ?? [];
      assert.equal(e.action === "created", seen.length === 0, `${e.ref ?? e.title}: ${e.action} after ${seen}`);
      assert.ok(!seen.includes("deleted"));
      records.set(e.entityId, [...seen, e.action]);
    }
    const scenario = await RiskScenario.findOne({ company: company._id, ref: 1 });
    const own = entries.filter((e) => e.entityId === String(scenario._id));
    assert.deepEqual([scenario.createdAt, scenario.updatedAt], [own[0].at, own.at(-1).at]);
  });

  test("ends with exactly the sample data, whatever changed on the way", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    const scenarios = await RiskScenario.find({ company: company._id }).sort({ ref: 1 }).lean();
    for (const [i, want] of data.SCENARIOS.entries()) {
      const { key, owner, locations, recommendations, ...plain } = want;
      for (const [k, v] of Object.entries(plain)) assert.equal(scenarios[i][k], v, `${key}.${k}`);
      assert.deepEqual(scenarios[i].recommendations.map((r) => [r.name, r.status]), recommendations.map((r) => [r.name, r.status]));
    }
    const api = await t.as(await User.findOne({ company: company._id, role: "admin" }));
    const incidents = (await api.get("/api/incidents").expect(200)).body.incidents.sort((a, b) => a.ref - b.ref);
    assert.deepEqual(incidents.map((x) => [x.description, x.paidLoss, x.lossReserves]), data.INCIDENTS.map((x) => [x.description, x.paidLoss ?? 0, x.lossReserves ?? 0]));
    assert.deepEqual((await api.get("/api/financing")).body.financing.deductibles, [...data.DEDUCTIBLES].sort((a, b) => b - a));
    assert.ok(!(await api.get("/api/strategy")).body.strategy.exposures.some((e) => e.name === "Drone operations"));
  });

  test("refuses to run twice, or to reuse a real company's name", async () => {
    await seedSampleCompany({ log: quiet });
    await assert.rejects(seedSampleCompany({ log: quiet }), /seed:reset/);
    await removeSampleCompanies(quiet);
    await assert.rejects(seedSampleCompany({ name: "real customer as", log: quiet }), /real company/);
    assert.equal(await Company.countDocuments({ sample: true }), 0); // nothing half-made left behind
  });

  test("without a password, sample users can't sign in", async () => {
    await seedSampleCompany({ log: quiet });
    for (const password of [PASSWORD, "", "sample", "sample.admin"]) {
      const res = await t.request().post("/api/auth/login").send({ email: "sample.admin@example.com", password });
      assert.notEqual(res.status, 200);
    }
  });

  test("with a password, sample users sign in with their email", async () => {
    await seedSampleCompany({ password: "sample-password-123", log: quiet });
    await t.request().post("/api/auth/login").send({ email: "sample.kari@example.com", password: "sample-password-123" }).expect(200);
  });

  test("remove deletes the sample company and leaves real companies alone", async () => {
    await seedSampleCompany({ log: quiet });
    await removeSampleCompanies(quiet);
    assert.equal(await Company.countDocuments({ sample: true }), 0);
    assert.equal(await User.countDocuments({ email: /@example\.com$/ }), 0);
    assert.equal(await RiskScenario.countDocuments(), 1);
    const api = await t.as(realAdmin);
    await api.get(`/api/scenarios/${realScenario.id}`).expect(200);
  });
});

describe("Admin → Sample data (superadmin)", () => {
  const waitForJob = (api) =>
    eventually(async () => {
      const body = (await api.get("/api/sample-company").expect(200)).body;
      return body.job?.state !== "running" && body;
    });

  test("create, reset and remove", async () => {
    const api = await t.as(await t.user({ role: "superadmin" }));
    assert.equal((await api.get("/api/sample-company").expect(200)).body.company, null);

    await api.post("/api/sample-company").send({}).expect(202);
    let state = await waitForJob(api);
    assert.equal(state.job.state, "done");
    assert.equal(state.company.counts.scenarios, 15);
    const firstId = state.company.id;
    await api.post("/api/sample-company").send({}).expect(409);

    await api.post("/api/sample-company/reset").send({ confirm: "wrong name" }).expect(400);
    await api.post("/api/sample-company/reset").send({ confirm: state.company.name.toUpperCase() }).expect(202);
    state = await waitForJob(api);
    assert.equal(state.job.state, "done");
    assert.notEqual(state.company.id, firstId);

    await api.delete("/api/sample-company").send({ confirm: state.company.name }).expect(202);
    state = await waitForJob(api);
    assert.equal(state.company, null);

    await (await t.as(realAdmin)).get(`/api/scenarios/${realScenario.id}`).expect(200);
  });

  test("a renamed sample company is still found and removed", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    await Company.updateOne({ _id: company._id }, { $set: { name: "Demo for Statkraft" } });
    const api = await t.as(await t.user({ role: "superadmin" }));
    await api.delete("/api/sample-company").send({ confirm: "Demo for Statkraft" }).expect(202);
    assert.equal((await waitForJob(api)).company, null);
  });

  test("can be turned off with SAMPLE_DATA_ENABLED=false", async () => {
    process.env.SAMPLE_DATA_ENABLED = "false";
    const api = await t.as(await t.user({ role: "superadmin" }));
    await api.get("/api/sample-company").expect(404);
    await api.post("/api/sample-company").send({}).expect(404);
  });
});
