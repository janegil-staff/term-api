// test/integration/history.test.js
// The History tab: who changed what, and when — and who may see it.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { startApi } from "../helpers/api.js";
import { removeSampleCompanies, seedSampleCompany } from "../../src/lib/sampleCompany.js";
import { HistoryEntry } from "../../src/models/HistoryEntry.js";
import { User } from "../../src/models/User.js";

let t, company, admin, kari, api, kariApi;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(async () => {
  await t.reset();
  company = await t.company({ name: "Acme" });
  admin = await t.user({ role: "admin", company, name: "Ada Admin" });
  kari = await t.user({ role: "user", company, name: "Kari" });
  api = await t.as(admin);
  kariApi = await t.as(kari);
});

const scenario = { exposure: "property", probability: "remote", severity: "critical", lossEstimate: 1000, description: "Warehouse fire" };
const incident = { type: "claim", dateIncurred: "2025-01-10", dateReported: "2025-01-11", description: "Water damage", paidLoss: 10 };
const history = async (client = api, query = "") => (await client.get(`/api/history${query}`).expect(200)).body;
const latest = async (client, query) => (await history(client, query)).entries[0];
const changeOf = (entry, label) => entry.changes.find((c) => c.label === label);
const newScenario = async (body = {}) => (await kariApi.post("/api/scenarios").send({ ...scenario, ...body }).expect(201)).body.scenario;

describe("what gets recorded", () => {
  test("a new scenario: who, when and its values", async () => {
    await newScenario();
    const { entries, total, people } = await history();
    assert.equal(total, 1);
    const [e] = entries;
    assert.deepEqual([e.area, e.action, e.ref, e.title], ["scenarios", "created", "RS-0001", "Warehouse fire"]);
    assert.deepEqual(e.actor, { id: String(kari._id), name: "Kari", role: "user" });
    assert.ok(Math.abs(Date.now() - new Date(e.at)) < 10_000);
    assert.deepEqual(changeOf(e, "Loss estimate"), { label: "Loss estimate", before: null, after: "NOK 1,000" });
    assert.deepEqual(people.map((p) => p.name), ["Kari"]);
  });

  test("an edit: only what changed, in words", async () => {
    const s = await newScenario({ recommendations: [{ name: "Sprinklers", targetProbability: "seldom", targetSeverity: "marginal" }] });
    const recommendations = [{ ...s.recommendations[0], status: "completed" }];
    await api.put(`/api/scenarios/${s.id}`).send({ ...scenario, owner: String(kari._id), lossEstimate: 2500, recommendations }).expect(200);
    const e = await latest();
    assert.equal(e.action, "updated");
    assert.equal(e.actor.name, "Ada Admin");
    assert.deepEqual(e.changes, [
      { label: "Owner", before: "None", after: "Kari" },
      { label: "Loss estimate", before: "NOK 1,000", after: "NOK 2,500" },
      { label: "Recommendation “Sprinklers” › Status", before: "Assigned", after: "Completed" },
    ]);
  });

  test("saving without changing anything adds nothing", async () => {
    const s = await newScenario();
    await kariApi.put(`/api/scenarios/${s.id}`).send(scenario).expect(200);
    assert.equal((await history()).total, 1);
  });

  test("failed changes add nothing", async () => {
    await kariApi.post("/api/scenarios").send({ ...scenario, exposure: "nope" }).expect(400);
    assert.equal((await history()).total, 0);
  });

  test("a deleted scenario keeps its values and says what else was affected", async () => {
    const s = await newScenario();
    await kariApi.post("/api/incidents").send({ ...incident, scenario: s.id }).expect(201);
    await api.delete(`/api/scenarios/${s.id}`).expect(200);
    const e = await latest();
    assert.deepEqual([e.action, e.ref, e.note], ["deleted", "RS-0001", "Also unlinked or removed 1 incident"]);
    assert.equal(changeOf(e, "Description").before, "Warehouse fire");
  });

  test("names stay as they were after a user is deleted", async () => {
    await newScenario();
    await api.delete(`/api/users/${kari._id}`).expect(200);
    assert.equal((await latest(api, "?area=scenarios")).actor.name, "Kari");
  });

  test("copies and scenarios made from an analysis say where they came from", async () => {
    const s = await newScenario();
    await kariApi.post(`/api/scenarios/${s.id}/duplicate`).expect(201);
    assert.equal((await latest()).note, "Copied from RS-0001");
    const bia = (await kariApi.post("/api/analytics/bia").send({ exposure: "business_interruption", description: "Outage", factors: [] }).expect(201)).body.bia;
    await kariApi.post(`/api/analytics/bia/${bia.id}/scenario`).expect(201);
    const [linked, made] = (await history()).entries;
    assert.deepEqual(changeOf(linked, "Risk scenario"), { label: "Risk scenario", before: "None", after: "RS-0003" });
    assert.equal(made.note, "Created from BI-0001");
  });

  test("incidents, correlations and reports", async () => {
    const i = (await kariApi.post("/api/incidents").send(incident).expect(201)).body.incident;
    await kariApi.put(`/api/incidents/${i.id}`).send({ ...incident, status: "closed", dateReported: "2025-01-12" }).expect(200);
    assert.deepEqual((await latest()).changes, [
      { label: "Status", before: "Open", after: "Closed" },
      { label: "Date reported", before: "11 Jan 2025", after: "12 Jan 2025" },
    ]);

    const [a, b] = [await newScenario(), await newScenario()];
    const body = { name: "Fire spreads", scenarioA: a.id, scenarioB: b.id, aToB: 0.2, bToA: 0 };
    const c = (await kariApi.post("/api/analytics/correlations").send(body).expect(201)).body.correlation;
    await kariApi.put(`/api/analytics/correlations/${c.id}`).send({ ...body, aToB: 0.35 }).expect(200);
    assert.deepEqual((await latest()).changes, [{ label: "A leads to B", before: "20%", after: "35%" }]);

    const r = (await kariApi.post("/api/reports").send({ title: "Annual", template: "risk_catalog" }).expect(201)).body.report;
    const blocks = r.blocks.map((x) => (x.type === "text" ? { ...x, text: "New intro" } : x));
    await kariApi.put(`/api/reports/${r.id}`).send({ title: "Annual 2026", owner: r.owner, subtitle: r.subtitle, blocks }).expect(200);
    const e = await latest();
    assert.deepEqual(e.changes.map((x) => x.label), ["Title", "Text under “Introduction” › Text"]);
    assert.equal(e.changes[1].after, "New intro");
  });

  test("strategy: a matrix cell, a renamed exposure and a reset", async () => {
    const s = (await api.get("/api/strategy").expect(200)).body.strategy;
    const matrix = s.matrix.map((row) => [...row]);
    const other = s.riskLevels.find((l) => l.key !== matrix[0][0]);
    const was = s.riskLevels.find((l) => l.key === matrix[0][0]);
    matrix[0][0] = other.key;
    await api.put("/api/strategy/matrix").send({ matrix, toleranceLevel: s.toleranceLevel }).expect(200);
    let e = await latest();
    assert.deepEqual([e.area, e.title], ["strategy", "Risk matrix"]);
    assert.deepEqual(e.changes, [{ label: `Matrix: ${s.probabilities[0].label} × ${s.severities[0].label}`, before: was.label, after: other.label }]);

    const exposures = s.exposures.map((x, i) => (i === 0 ? { ...x, name: "Zebra" } : x));
    await api.put("/api/strategy/exposures").send({ exposures }).expect(200);
    assert.deepEqual((await latest()).changes, [{ label: `Risk exposure “${s.exposures[0].name}” › Name`, before: s.exposures[0].name, after: "Zebra" }]);

    await api.post("/api/strategy/reset").send({ section: "matrix" }).expect(200);
    e = await latest();
    assert.equal((await history(api, `?entity=${encodeURIComponent(e.entityId)}`)).total, 2); // the matrix only, not exposures
    assert.equal(e.note, "Reset to the defaults");
    assert.equal(e.changes[0].after, was.label);
  });

  test("financing, structure and currency", async () => {
    await api.put("/api/financing/deductibles").send({ deductibles: [5000, 1000] }).expect(200);
    assert.deepEqual((await latest()).changes, [{ label: "Deductibles", before: "NOK 1,000,000, NOK 100,000, NOK 10,000", after: "NOK 5,000, NOK 1,000" }]);
    await api.post("/api/strategy/exposures").send({ name: "Drones" }).expect(201);
    const { lossFactors } = (await api.get("/api/financing").expect(200)).body.financing;
    lossFactors[0].developmentFactors = { drones: 1.5 };
    await api.put("/api/financing/loss-factors").send({ lossFactors }).expect(200);
    assert.deepEqual((await latest()).changes, [{ label: `Loss factors “${lossFactors[0].year}” › Drones`, before: "1", after: "1.5" }]);

    const oslo = (await api.post("/api/company/locations").send({ name: "Oslo", country: "NO" }).expect(201)).body.item;
    assert.equal(changeOf(await latest(), "Country").after, "Norway");
    await newScenario({ locations: [oslo.id] });
    await newScenario();
    await api.delete(`/api/company/locations/${oslo.id}`).expect(200);
    assert.equal((await latest()).note, "Also removed from 1 risk scenario");

    await api.put("/api/company/currency").send({ currency: "EUR", rate: 0.1 }).expect(200);
    const e = await latest();
    assert.deepEqual(changeOf(e, "Currency"), { label: "Currency", before: "NOK", after: "EUR" });
    assert.equal(e.note, "All stored amounts were converted (1 NOK = 0.1 EUR)");
  });

  test("users: role changes and passwords, never the password itself", async () => {
    await api.patch(`/api/users/${kari._id}`).send({ role: "readonly", password: "a-brand-new-password" }).expect(200);
    const e = await latest();
    assert.deepEqual(e.changes, [{ label: "Role", before: "User", after: "Read only" }]);
    assert.equal(e.note, "Password changed");
    await api.post(`/api/users/${kari._id}/reset-2fa`).expect(200);
    assert.equal((await latest()).note, "Two-factor authentication was reset");
    const raw = JSON.stringify(await HistoryEntry.find().lean());
    assert.ok(!raw.includes("a-brand-new-password") && !raw.includes("$2"));
  });

  test("a user moved between companies shows on both sides without naming the other company", async () => {
    const other = await t.company({ name: "Bravo" });
    const superApi = await t.as(await t.user({ role: "superadmin" }));
    await superApi.patch(`/api/users/${kari._id}`).send({ companyId: String(other._id) }).expect(200);
    const out = await latest(superApi, `?company=${company._id}`);
    const into = await latest(superApi, `?company=${other._id}`);
    assert.deepEqual([out.action, out.note, into.action, into.note], ["deleted", "Moved out of the company", "created", "Moved into the company"]);
    assert.ok(!JSON.stringify(out).includes("Bravo") && !JSON.stringify(into).includes("Acme"));
  });

  test("licenses changed by a superadmin", async () => {
    const superApi = await t.as(await t.user({ role: "superadmin", name: "Sue" }));
    await superApi.patch(`/api/companies/${company._id}`).send({ maxUsers: 30 }).expect(200);
    const e = await latest();
    assert.deepEqual([e.actor.name, e.changes], ["Sue", [{ label: "User licenses", before: "20", after: "30" }]]);
  });
});

describe("who can see it", () => {
  test("only your own company's history", async () => {
    await newScenario();
    const other = await t.company();
    const otherApi = await t.as(await t.user({ role: "admin", company: other }));
    assert.equal((await history(otherApi)).total, 0);
    assert.equal((await history(otherApi, `?company=${company._id}`)).total, 0);
    const superApi = await t.as(await t.user({ role: "superadmin" }));
    await superApi.get("/api/history").expect(400);
    assert.equal((await history(superApi, `?company=${company._id}`)).total, 1);
  });

  test("user changes are for admins only", async () => {
    await api.patch(`/api/users/${kari._id}`).send({ name: "Kari N" }).expect(200);
    assert.equal((await history(api)).total, 1);
    for (const client of [kariApi, await t.as(await t.user({ role: "readonly", company }))]) {
      const body = await history(client);
      assert.equal(body.total, 0);
      assert.equal(body.people.length, 0);
      assert.ok(!body.areas.includes("users"));
      await client.get("/api/history?area=users").expect(403);
      assert.equal((await history(client, `?entity=${kari._id}`)).total, 0);
    }
  });

  test("signed-out visitors get nothing, and nobody can edit or delete history", async () => {
    await t.request().get("/api/history").expect(401);
    await newScenario();
    const { id } = await latest();
    await api.delete(`/api/history/${id}`).expect(404);
    await api.put(`/api/history/${id}`).send({}).expect(404);
    await api.post("/api/history").send({}).expect(404);
  });

  test("guests don't see the names of superadmins", async () => {
    const { company: sample } = await seedSampleCompany({ log: () => {} });
    const superApi = await t.as(await t.user({ role: "superadmin", name: "Secret Sue" }));
    await superApi.post(`/api/company/insurers?company=${sample._id}`).send({ name: "New insurer" }).expect(201);
    await t.request().post("/api/auth/guest").expect(200);
    const guestApi = await t.as(await User.findOne({ company: sample._id, guest: true }), { mfa: false });
    const body = await history(guestApi);
    assert.equal(body.entries[0].actor.name, "TERM administrator");
    assert.ok(!JSON.stringify(body).includes("Secret Sue"));
    await removeSampleCompanies(() => {});
    assert.equal(await HistoryEntry.countDocuments({ company: sample._id }), 0);
  });
});

describe("finding changes", () => {
  test("by module, person, action, record and text", async () => {
    const s = await newScenario();
    await api.put(`/api/scenarios/${s.id}`).send({ ...scenario, causes: "Faulty wiring (old)" }).expect(200);
    await kariApi.post("/api/incidents").send(incident).expect(201);
    const total = async (q) => (await history(api, q)).total;
    assert.equal(await total(""), 3);
    assert.equal(await total("?area=incidents"), 1);
    assert.equal(await total(`?user=${admin._id}`), 1);
    assert.equal(await total("?action=created"), 2);
    assert.equal(await total(`?entity=${s.id}`), 2);
    assert.equal(await total("?q=rs-0001"), 2);
    assert.equal(await total(`?q=${encodeURIComponent("wiring (old")}`), 1);
    await api.get("/api/history?area=nope").expect(400);
    await api.get("/api/history?cursor=nope").expect(400);
  });

  test("by date: from is included, to is not", async () => {
    await newScenario();
    await newScenario();
    const days = ["2026-03-01T10:00:00Z", "2026-03-02T00:00:00Z"];
    const all = await HistoryEntry.find().sort({ _id: 1 });
    for (const [i, e] of all.entries()) await HistoryEntry.updateOne({ _id: e._id }, { $set: { at: new Date(days[i]) } });
    const refs = async (q) => (await history(api, q)).entries.map((e) => e.ref);
    assert.deepEqual(await refs("?to=2026-03-02T00:00:00.000Z"), ["RS-0001"]);
    assert.deepEqual(await refs("?from=2026-03-02T00:00:00.000Z"), ["RS-0002"]);
    assert.deepEqual(await refs(""), ["RS-0002", "RS-0001"]);
  });

  test("pages through everything once, even when changes share a timestamp", async () => {
    for (let i = 0; i < 7; i++) await newScenario();
    await HistoryEntry.updateMany({}, { $set: { at: new Date("2026-03-01T10:00:00Z") } });
    const seen = [];
    let cursor = "";
    do {
      const body = await history(api, `?limit=3${cursor && `&cursor=${cursor}`}`);
      if (cursor) assert.equal(body.total, undefined);
      seen.push(...body.entries.map((e) => e.ref));
      cursor = body.nextCursor;
    } while (cursor);
    assert.deepEqual(seen, [7, 6, 5, 4, 3, 2, 1].map((n) => `RS-000${n}`));
  });
});
