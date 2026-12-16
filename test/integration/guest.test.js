// test/integration/guest.test.js
// "Continue as guest": read-only access to the sample company, through one shared account.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { startApi } from "../helpers/api.js";
import { removeSampleCompanies, seedSampleCompany } from "../../src/lib/sampleCompany.js";
import { User } from "../../src/models/User.js";

let t;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(() => t.reset());
afterEach(() => delete process.env.GUEST_LOGIN_ENABLED);

const quiet = () => {};
async function guestAgent() {
  const agent = request.agent(t.app);
  const res = await agent.post("/api/auth/guest").expect(200);
  return { agent, user: res.body.user };
}

describe("availability", () => {
  test("not offered without a sample company", async () => {
    await t.company({ name: "Real AS" });
    assert.deepEqual((await t.request().get("/api/auth/guest").expect(200)).body, { available: false, company: null });
    const res = await t.request().post("/api/auth/guest").expect(404);
    assert.equal(res.body.code, "GUEST_UNAVAILABLE");
  });

  test("offered when there is a sample company", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    assert.deepEqual((await t.request().get("/api/auth/guest").expect(200)).body, { available: true, company: company.name });
  });

  test("can be turned off with GUEST_LOGIN_ENABLED=false", async () => {
    await seedSampleCompany({ log: quiet });
    process.env.GUEST_LOGIN_ENABLED = "false";
    assert.equal((await t.request().get("/api/auth/guest")).body.available, false);
    await t.request().post("/api/auth/guest").expect(404);
  });

  test("can be turned off by disabling the Guest user", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    const { user } = await guestAgent();
    const admin = await User.findOne({ company: company._id, role: "admin" });
    await (await t.as(admin)).patch(`/api/users/${user.id}`).send({ active: false }).expect(200);
    assert.equal((await t.request().get("/api/auth/guest")).body.available, false);
    await t.request().post("/api/auth/guest").expect(404);
    await (await t.as(admin)).patch(`/api/users/${user.id}`).send({ active: true }).expect(200);
    await t.request().post("/api/auth/guest").expect(200);
  });
});

describe("a guest", () => {
  test("is a read-only user in the sample company", async () => {
    await seedSampleCompany({ log: quiet });
    const { agent, user } = await guestAgent();
    assert.equal(user.role, "readonly");
    assert.equal(user.guest, true);
    assert.equal(user.company.name, "Nordhavn Logistikk AS (sample)");
    assert.equal((await agent.get("/api/scenarios").expect(200)).body.scenarios.length, 15);
    await agent.get("/api/incidents").expect(200);
    await agent.get("/api/analytics").expect(200);
    await agent.get("/api/reports").expect(200);
  });

  test("can't change any data", async () => {
    await seedSampleCompany({ log: quiet });
    const { agent } = await guestAgent();
    const scenario = (await agent.get("/api/scenarios")).body.scenarios[0];
    await agent.post("/api/scenarios").send({ exposure: "property", probability: "remote", severity: "critical" }).expect(403);
    await agent.put(`/api/scenarios/${scenario.id}`).send({ exposure: "property", probability: "remote", severity: "critical" }).expect(403);
    await agent.delete(`/api/scenarios/${scenario.id}`).expect(403);
    await agent.post("/api/incidents").send({ type: "near_miss", dateIncurred: "2025-01-01", dateReported: "2025-01-01" }).expect(403);
    await agent.post("/api/reports").send({ title: "x" }).expect(403);
    await agent.put("/api/company/currency").send({ currency: "EUR", rate: 0.1 }).expect(403);
    await agent.get("/api/users").expect(403);
  });

  test("can't change the shared account", async () => {
    await seedSampleCompany({ log: quiet });
    const { agent } = await guestAgent();
    for (const path of ["/api/auth/password", "/api/auth/2fa/setup", "/api/auth/2fa/enable", "/api/auth/2fa/disable", "/api/auth/2fa/recovery-codes"]) {
      const res = await agent.post(path).send({ currentPassword: "x", newPassword: "long-password-1", code: "123456" });
      assert.equal(res.status, 403, path);
      assert.equal(res.body.code, "GUEST_READ_ONLY", path);
    }
  });

  test("signing out everywhere doesn't sign out other guests", async () => {
    await seedSampleCompany({ log: quiet });
    const one = await guestAgent();
    const two = await guestAgent();
    assert.equal(one.user.id, two.user.id); // the same shared account
    await one.agent.post("/api/auth/logout").send({ everywhere: true }).expect(200);
    await two.agent.get("/api/scenarios").expect(200);
  });

  test("can't sign in with a password", async () => {
    await seedSampleCompany({ log: quiet });
    const { user } = await guestAgent();
    await t.request().post("/api/auth/login").send({ email: user.email, password: "" }).expect(400);
    await t.request().post("/api/auth/login").send({ email: user.email, password: "guest" }).expect(401);
  });

  test("isn't offered as an owner and doesn't use a license", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    const { user } = await guestAgent();
    const admin = await User.findOne({ company: company._id, role: "admin" });
    const api = await t.as(admin);
    const people = (await api.get("/api/scenarios").expect(200)).body.people;
    assert.ok(people.length > 0 && people.every((p) => p.id !== user.id));
    await api.post("/api/scenarios").send({ exposure: "property", probability: "remote", severity: "critical", owner: user.id }).expect(400);
    const license = (await api.get("/api/users").expect(200)).body.license;
    assert.equal(license.used, 4); // the four sample users, not the guest
  });

  test("the guest account can only be turned on or off by admins", async () => {
    const { company } = await seedSampleCompany({ log: quiet });
    const { user } = await guestAgent();
    const api = await t.as(await User.findOne({ company: company._id, role: "admin" }));
    await api.patch(`/api/users/${user.id}`).send({ password: "long-password-1" }).expect(400);
    await api.patch(`/api/users/${user.id}`).send({ role: "user" }).expect(400);
    await api.post(`/api/users/${user.id}/invite`).expect(400);
  });

  test("is removed with the sample company, which ends guest sessions", async () => {
    await seedSampleCompany({ log: quiet });
    const { agent } = await guestAgent();
    await removeSampleCompanies(quiet);
    await agent.get("/api/scenarios").expect(401);
    assert.equal(await User.countDocuments({ guest: true }), 0);
  });

  test("a reset sample company gets a new guest account", async () => {
    await seedSampleCompany({ log: quiet });
    const first = await guestAgent();
    await removeSampleCompanies(quiet);
    await seedSampleCompany({ log: quiet });
    const second = await guestAgent();
    assert.notEqual(first.user.id, second.user.id);
    assert.equal((await second.agent.get("/api/scenarios").expect(200)).body.scenarios.length, 15);
  });
});
