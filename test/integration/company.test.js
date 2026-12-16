// test/integration/company.test.js
// Company settings: currency conversion and what happens when structure items are deleted.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { startApi } from "../helpers/api.js";

let t, company, api;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(async () => {
  await t.reset();
  company = await t.company();
  api = await t.as(await t.user({ role: "admin", company }));
});

describe("changing currency", () => {
  test("converts every stored amount and records the change", async () => {
    const location = (await api.post("/api/company/locations").send({ name: "Oslo", annualRevenue: 1000, grossProfit: 120 }).expect(201)).body.item;
    const s = (await api.post("/api/scenarios").send({
      exposure: "property", probability: "remote", severity: "critical", lossEstimate: 1000, netIncomeLoss: 500, locations: [location.id],
      recommendations: [{ name: "Sprinklers", targetProbability: "seldom", targetSeverity: "marginal", targetLoss: 100, implementationCost: 50, annualOperationCost: 10 }],
    }).expect(201)).body.scenario;
    const i = (await api.post("/api/incidents").send({ type: "claim", dateIncurred: "2025-01-10", dateReported: "2025-01-11", paidLoss: 200, lossReserves: 100, insurer: "If", retainedLoss: 50 }).expect(201)).body.incident;
    const b = (await api.post("/api/analytics/bia").send({ exposure: "business_interruption", monthlyGrossProfit: 1000, factors: [{ name: "x", beginMonth: 0, endMonth: 1, reducedLevel: 100, extraCost: 300 }] }).expect(201)).body.bia;
    await api.put("/api/financing/deductibles").send({ deductibles: [1000, 5000] }).expect(200);

    const res = await api.put("/api/company/currency").send({ currency: "eur", rate: 0.1 }).expect(200);
    assert.equal(res.body.currency, "EUR");
    assert.deepEqual(res.body.history.map(({ from, to, rate }) => ({ from, to, rate })), [{ from: "NOK", to: "EUR", rate: 0.1 }]);

    const scenario = (await api.get(`/api/scenarios/${s.id}`).expect(200)).body.scenario;
    assert.equal(scenario.lossEstimate, 100);
    assert.equal(scenario.netIncomeLoss, 50);
    assert.equal(scenario.recommendations[0].targetLoss, 10);
    assert.equal(scenario.recommendations[0].implementationCost, 5);
    assert.equal(scenario.recommendations[0].annualOperationCost, 1);

    const incident = (await api.get(`/api/incidents/${i.id}`).expect(200)).body.incident;
    assert.deepEqual([incident.paidLoss, incident.lossReserves, incident.retainedLoss], [20, 10, 5]);

    const analytics = (await api.get("/api/analytics").expect(200)).body;
    const bia = analytics.bias.find((x) => x.id === b.id);
    assert.equal(bia.factors[0].extraCost, 30);

    const setup = (await api.get("/api/company").expect(200)).body;
    assert.equal(setup.company.currency, "EUR");
    assert.equal(setup.structure.locations[0].annualRevenue, 100);
    assert.equal(setup.structure.locations[0].grossProfit, 12);

    assert.deepEqual((await api.get("/api/financing").expect(200)).body.financing.deductibles, [500, 100]);
    assert.equal((await api.get("/api/auth/me").expect(200)).body.user.company.currency, "EUR");
  });

  test("other companies' amounts are not converted", async () => {
    const other = await t.company();
    const otherApi = await t.as(await t.user({ role: "admin", company: other }));
    const s = (await otherApi.post("/api/scenarios").send({ exposure: "property", probability: "remote", severity: "critical", lossEstimate: 1000 }).expect(201)).body.scenario;
    await api.put("/api/company/currency").send({ currency: "EUR", rate: 0.1 }).expect(200);
    assert.equal((await otherApi.get(`/api/scenarios/${s.id}`).expect(200)).body.scenario.lossEstimate, 1000);
  });

  test("a rate of 0 or below is refused", async () => {
    await api.put("/api/company/currency").send({ currency: "EUR", rate: 0 }).expect(400);
    await api.put("/api/company/currency").send({ currency: "EUR", rate: -1 }).expect(400);
  });
});

describe("deleting structure", () => {
  test("a deleted location is removed from scenarios, incidents, analyses and projects", async () => {
    const oslo = (await api.post("/api/company/locations").send({ name: "Oslo" }).expect(201)).body.item;
    const bergen = (await api.post("/api/company/locations").send({ name: "Bergen" }).expect(201)).body.item;
    const both = [oslo.id, bergen.id];
    const s = (await api.post("/api/scenarios").send({ exposure: "property", probability: "remote", severity: "critical", locations: both }).expect(201)).body.scenario;
    const i = (await api.post("/api/incidents").send({ type: "near_miss", dateIncurred: "2025-01-10", dateReported: "2025-01-10", locations: both }).expect(201)).body.incident;
    await api.post("/api/analytics/bia").send({ exposure: "business_interruption", locations: both, factors: [] }).expect(201);
    await api.post("/api/company/projects").send({ name: "New site", locations: both }).expect(201);

    await api.delete(`/api/company/locations/${oslo.id}`).expect(200);

    assert.deepEqual((await api.get(`/api/scenarios/${s.id}`)).body.scenario.locations, [bergen.id]);
    assert.deepEqual((await api.get(`/api/incidents/${i.id}`)).body.incident.locations, [bergen.id]);
    assert.deepEqual((await api.get("/api/analytics")).body.bias[0].locations, [bergen.id]);
    assert.deepEqual((await api.get("/api/company")).body.structure.projects[0].locations, [bergen.id]);
  });

  test("a deleted insurer keeps its name on claims, which stay insured", async () => {
    const ins = (await api.post("/api/company/insurers").send({ name: "Gjensidige" }).expect(201)).body.item;
    const i = (await api.post("/api/incidents").send({ type: "claim", dateIncurred: "2025-01-10", dateReported: "2025-01-11", paidLoss: 1000, insurerId: ins.id, retainedLoss: 100 }).expect(201)).body.incident;
    assert.equal(i.transferredLoss, 900);

    await api.delete(`/api/company/insurers/${ins.id}`).expect(200);
    const after = (await api.get(`/api/incidents/${i.id}`)).body.incident;
    assert.equal(after.insurerId, null);
    assert.equal(after.insurer, "Gjensidige");
    assert.equal(after.transferredLoss, 900);
  });

  test("the default geo zones are created once", async () => {
    const first = (await api.get("/api/company").expect(200)).body.structure.geoZones;
    const second = (await api.get("/api/company").expect(200)).body.structure.geoZones;
    assert.equal(first.length, 6);
    assert.equal(second.length, 6);
  });

  test("names are unique per company, ignoring case", async () => {
    await api.post("/api/company/locations").send({ name: "Oslo" }).expect(201);
    await api.post("/api/company/locations").send({ name: "OSLO" }).expect(409);
  });
});
