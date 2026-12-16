// test/integration/roles.test.js
// What read-only users, users, admins and superadmins may do.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { startApi } from "../helpers/api.js";

let t, company;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(async () => {
  await t.reset();
  company = await t.company();
});

const scenario = { exposure: "property", probability: "remote", severity: "critical", lossEstimate: 1000 };
const incident = { type: "claim", dateIncurred: "2025-01-10", dateReported: "2025-01-11", paidLoss: 10 };

describe("read-only users", () => {
  test("can look but not change", async () => {
    const api = await t.as(await t.user({ role: "readonly", company }));
    await api.get("/api/scenarios").expect(200);
    await api.get("/api/incidents").expect(200);
    await api.get("/api/strategy").expect(200);
    await api.post("/api/scenarios").send(scenario).expect(403);
    await api.post("/api/incidents").send(incident).expect(403);
    await api.post("/api/reports").send({ title: "x" }).expect(403);
    await api.post("/api/analytics/bia").send({ exposure: "business_interruption", factors: [] }).expect(403);
  });
});

describe("users", () => {
  test("can register scenarios and incidents", async () => {
    const api = await t.as(await t.user({ role: "user", company }));
    await api.post("/api/scenarios").send(scenario).expect(201);
    await api.post("/api/incidents").send(incident).expect(201);
  });

  test("can't change company settings, strategy, users or financing settings", async () => {
    const api = await t.as(await t.user({ role: "user", company }));
    await api.put("/api/company/currency").send({ currency: "EUR", rate: 0.1 }).expect(403);
    await api.post("/api/company/locations").send({ name: "Oslo" }).expect(403);
    await api.put("/api/strategy/matrix").send({}).expect(403);
    await api.put("/api/financing/deductibles").send({ deductibles: [1000] }).expect(403);
    await api.get("/api/users").expect(403);
  });

  test("can delete only what they created; admins can delete anything", async () => {
    const kari = await t.user({ role: "user", company });
    const ola = await t.user({ role: "user", company });
    const admin = await t.user({ role: "admin", company });
    const kariApi = await t.as(kari);
    const id = (await kariApi.post("/api/incidents").send(incident).expect(201)).body.incident.id;
    const id2 = (await kariApi.post("/api/incidents").send(incident).expect(201)).body.incident.id;

    await (await t.as(ola)).delete(`/api/incidents/${id}`).expect(403);
    await kariApi.delete(`/api/incidents/${id}`).expect(200);
    await (await t.as(admin)).delete(`/api/incidents/${id2}`).expect(200);
  });
});

describe("company admins", () => {
  test("manage their company but not other companies or sample data", async () => {
    const api = await t.as(await t.user({ role: "admin", company }));
    await api.put("/api/company/currency").send({ currency: "EUR", rate: 0.1 }).expect(200);
    await api.get("/api/users").expect(200);
    await api.get("/api/companies").expect(403);
    await api.post("/api/companies").send({ name: "New", maxUsers: 5 }).expect(403);
    await api.get("/api/sample-company").expect(403);
    await api.post("/api/sample-company").expect(403);
  });

  test("can't create admins or superadmins", async () => {
    const api = await t.as(await t.user({ role: "admin", company }));
    for (const role of ["admin", "superadmin"]) {
      await api.post("/api/users").send({ name: "X", email: `${role}@x.no`, password: "long-password-1", role }).expect(403);
    }
    await api.post("/api/users").send({ name: "Kari", email: "kari@x.no", password: "long-password-1", role: "user" }).expect(201);
  });

  test("can't promote themselves", async () => {
    const admin = await t.user({ role: "admin", company });
    const api = await t.as(admin);
    await api.patch(`/api/users/${admin._id}`).send({ role: "superadmin" });
    const me = (await api.get("/api/auth/me").expect(200)).body.user;
    assert.equal(me.role, "admin");
  });
});

describe("licenses", () => {
  test("a full company can't get more active users", async () => {
    const small = await t.company({ maxUsers: 1 });
    const api = await t.as(await t.user({ role: "admin", company: small }));
    const res = await api.post("/api/users").send({ name: "Kari", email: "kari@x.no", password: "long-password-1", role: "user" }).expect(409);
    assert.equal(res.body.code, "NO_LICENSES");
  });
});
