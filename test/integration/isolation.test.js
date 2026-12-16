// test/integration/isolation.test.js
// Each company only ever sees and changes its own data. Someone else's records are a 404,
// so their existence isn't revealed either.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { startApi } from "../helpers/api.js";

let t;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start

// Company A with one of everything, made through the API by its own users
let a, b, adminA, adminB, userB, ids;
beforeEach(async () => {
  await t.reset();
  a = await t.company({ name: "Acme" });
  b = await t.company({ name: "Bravo" });
  adminA = await t.user({ role: "admin", company: a });
  adminB = await t.user({ role: "admin", company: b });
  userB = await t.user({ role: "user", company: b });

  const api = await t.as(adminA);
  const scenario = (await api.post("/api/scenarios").send({ exposure: "property", probability: "remote", severity: "critical", description: "A's secret", lossEstimate: 1000 }).expect(201)).body.scenario;
  const incident = (await api.post("/api/incidents").send({ type: "claim", dateIncurred: "2025-01-10", dateReported: "2025-01-11", description: "A's claim", paidLoss: 50 }).expect(201)).body.incident;
  const report = (await api.post("/api/reports").send({ title: "A's report", template: "blank" }).expect(201)).body.report;
  const bia = (await api.post("/api/analytics/bia").send({ exposure: "business_interruption", description: "A's BIA", monthlyGrossProfit: 100, factors: [] }).expect(201)).body.bia;
  const location = (await api.post("/api/company/locations").send({ name: "Bergen" }).expect(201)).body.item;
  ids = { scenario: scenario.id, incident: incident.id, report: report.id, bia: bia.id, location: location.id };
});

describe("another company's records", () => {
  test("don't show up in lists", async () => {
    for (const viewer of [adminB, userB]) {
      const api = await t.as(viewer);
      assert.equal((await api.get("/api/scenarios").expect(200)).body.scenarios.length, 0);
      assert.equal((await api.get("/api/incidents").expect(200)).body.incidents.length, 0);
      assert.equal((await api.get("/api/reports").expect(200)).body.reports.length, 0);
      const analytics = (await api.get("/api/analytics").expect(200)).body;
      assert.equal(analytics.bias.length, 0);
      assert.equal(analytics.scenarios.length, 0);
      assert.equal((await api.get("/api/company").expect(200)).body.structure.locations.length, 0);
      assert.equal((await api.get("/api/financing").expect(200)).body.claims.length, 0);
    }
  });

  test("can't be read by id", async () => {
    const api = await t.as(adminB);
    await api.get(`/api/scenarios/${ids.scenario}`).expect(404);
    await api.get(`/api/incidents/${ids.incident}`).expect(404);
    await api.get(`/api/reports/${ids.report}`).expect(404);
  });

  test("can't be changed", async () => {
    const api = await t.as(adminB);
    await api.put(`/api/scenarios/${ids.scenario}`).send({ exposure: "property", probability: "remote", severity: "critical", description: "hacked" }).expect(404);
    await api.put(`/api/incidents/${ids.incident}`).send({ type: "claim", dateIncurred: "2025-01-10", dateReported: "2025-01-11", description: "hacked" }).expect(404);
    await api.put(`/api/analytics/bia/${ids.bia}`).send({ exposure: "business_interruption", description: "hacked", factors: [] }).expect(404);
    await api.put(`/api/company/locations/${ids.location}`).send({ name: "hacked" }).expect(404);
    await api.post(`/api/scenarios/${ids.scenario}/duplicate`).expect(404);
    await api.post(`/api/reports/${ids.report}/duplicate`).expect(404);

    const own = await t.as(adminA);
    assert.equal((await own.get(`/api/scenarios/${ids.scenario}`).expect(200)).body.scenario.description, "A's secret");
  });

  test("can't be deleted", async () => {
    const api = await t.as(adminB);
    await api.delete(`/api/scenarios/${ids.scenario}`).expect(404);
    await api.delete(`/api/incidents/${ids.incident}`).expect(404);
    await api.delete(`/api/reports/${ids.report}`).expect(404);
    await api.delete(`/api/analytics/bia/${ids.bia}`).expect(404);
    await api.delete(`/api/company/locations/${ids.location}`).expect(404);

    const own = await t.as(adminA);
    assert.equal((await own.get("/api/scenarios").expect(200)).body.scenarios.length, 1);
  });

  test("can't be linked to your own records", async () => {
    const api = await t.as(adminB);
    await api.post("/api/scenarios").send({ exposure: "property", probability: "remote", severity: "critical", locations: [ids.location] }).expect(400);
    await api.post("/api/incidents").send({ type: "claim", dateIncurred: "2025-01-10", dateReported: "2025-01-11", scenario: ids.scenario }).expect(400);
  });

  test("?company= is ignored for everyone but superadmins", async () => {
    const api = await t.as(adminB);
    const res = await api.get(`/api/scenarios?company=${a._id}`).expect(200);
    assert.equal(res.body.scenarios.length, 0);
    await api.put(`/api/scenarios/${ids.scenario}?company=${a._id}`).send({ exposure: "property", probability: "remote", severity: "critical" }).expect(404);
  });

  test("users in another company are hidden from admins", async () => {
    const api = await t.as(adminB);
    const list = (await api.get("/api/users").expect(200)).body.users;
    assert.ok(list.every((u) => u.company?.id === String(b._id)));
    await api.get(`/api/users/${adminA._id}`).expect(404);
    await api.patch(`/api/users/${adminA._id}`).send({ name: "hacked" }).expect(404);
    await api.delete(`/api/users/${adminA._id}`).expect(404);
  });
});

describe("superadmins", () => {
  test("must choose a company", async () => {
    const api = await t.as(await t.user({ role: "superadmin" }));
    const res = await api.get("/api/scenarios").expect(400);
    assert.equal(res.body.code, "COMPANY_REQUIRED");
  });

  test("see the company they choose", async () => {
    const api = await t.as(await t.user({ role: "superadmin" }));
    assert.equal((await api.get(`/api/scenarios?company=${a._id}`).expect(200)).body.scenarios.length, 1);
    assert.equal((await api.get(`/api/scenarios?company=${b._id}`).expect(200)).body.scenarios.length, 0);
  });
});
