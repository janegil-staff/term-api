#!/usr/bin/env bash
# out/apply-tests-fix-api.sh
# Downloads MongoDB once before the tests start (fixes the parallel first-run download race).
# Run from the root of your term-api repo, after apply-tests-api.sh:  bash apply-tests-fix-api.sh
set -euo pipefail

if [ ! -f package.json ] || ! grep -q '"name": "term-api"' package.json; then
  echo "Run this from the root of the term-api repo." >&2; exit 1
fi


mkdir -p "$(dirname 'test/README.md')"
cat > 'test/README.md' <<'__TERM_EOF__'
# Tests

```bash
npm test            # everything (unit + integration)
npm run test:unit   # only the calculations, no database
node --test test/integration/auth.test.js   # one file
```

- `test/unit` — the calculation libraries (risk levels, EAL, NPV, incident amounts, BIA, loss forecast).
  Expected numbers come from the old TERM app.
- `test/integration` — the real Express app against a real MongoDB running in memory:
  sign-in, company isolation, roles, company settings, sample data, users.

The first `npm test` downloads MongoDB once (about 85 MB, cached in `~/.cache/mongodb-binaries`) before
the tests start. Running a single file with `node --test` skips that step, so run `npm test` once first.
To use a `mongod` you already have, set `MONGOMS_SYSTEM_BINARY=/path/to/mongod`.

Helpers in `test/helpers/api.js`: `startApi()`, `t.reset()`, `t.company()`, `t.user()`,
`await t.as(user)` for a signed-in client, and `eventually()` for background jobs.
__TERM_EOF__

mkdir -p "$(dirname 'test/helpers/prepare-mongo.js')"
cat > 'test/helpers/prepare-mongo.js' <<'__TERM_EOF__'
// test/helpers/prepare-mongo.js
// Runs before `npm test` (pretest): downloads MongoDB once, so the test files that start
// in parallel don't all try to download it at the same time.
import { MongoBinary } from "mongodb-memory-server";

const path = await MongoBinary.getPath();
console.log(`MongoDB for tests: ${path}`);
__TERM_EOF__

mkdir -p "$(dirname 'test/integration/auth.test.js')"
cat > 'test/integration/auth.test.js' <<'__TERM_EOF__'
// test/integration/auth.test.js
// Sign-in with email, lockout, disabled accounts, 2FA and signing out.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { PASSWORD, startApi } from "../helpers/api.js";
import { encrypt } from "../../src/lib/crypto.js";
import { base32Decode, currentStep, generateTotpSecret, hotp } from "../../src/lib/totp.js";
import { User } from "../../src/models/User.js";

let t;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(() => t.reset());

const login = (agent, body) => agent.post("/api/auth/login").send(body);

describe("sign in with email", () => {
  test("works with the right email and password, and the session works", async () => {
    const company = await t.company();
    await t.user({ company, email: "kari@acme.no" });
    const agent = request.agent(t.app);
    const res = await login(agent, { email: "kari@acme.no", password: PASSWORD }).expect(200);
    assert.equal(res.body.user.email, "kari@acme.no");
    assert.equal(res.body.mfaSetupRequired, false);
    await agent.get("/api/scenarios").expect(200);
  });

  test("email is case-insensitive and trimmed", async () => {
    await t.user({ company: await t.company(), email: "kari@acme.no" });
    await login(t.request(), { email: "  KARI@Acme.no ", password: PASSWORD }).expect(200);
  });

  test("username can't be used to sign in", async () => {
    const u = await t.user({ company: await t.company() });
    const res = await login(t.request(), { email: u.username, password: PASSWORD }).expect(401);
    assert.equal(res.body.error, "Invalid email or password");
  });

  test("wrong password and unknown email give the same answer", async () => {
    await t.user({ company: await t.company(), email: "kari@acme.no" });
    const a = await login(t.request(), { email: "kari@acme.no", password: "wrong-password" }).expect(401);
    const b = await login(t.request(), { email: "nobody@acme.no", password: PASSWORD }).expect(401);
    assert.equal(a.body.error, b.body.error);
  });

  test("missing email is a validation error", async () => {
    const res = await login(t.request(), { password: PASSWORD }).expect(400);
    assert.ok(res.body.fields.email);
  });

  test("account locks after 5 wrong passwords, even for the right one", async () => {
    await t.user({ company: await t.company(), email: "kari@acme.no" });
    for (let i = 0; i < 5; i++) await login(t.request(), { email: "kari@acme.no", password: "wrong-password" }).expect(401);
    await login(t.request(), { email: "kari@acme.no", password: PASSWORD }).expect(423);
  });

  test("disabled users can't sign in", async () => {
    await t.user({ company: await t.company(), email: "kari@acme.no", active: false });
    await login(t.request(), { email: "kari@acme.no", password: PASSWORD }).expect(403);
  });

  test("users in a disabled company can't sign in", async () => {
    await t.user({ company: await t.company({ active: false }), email: "kari@acme.no" });
    await login(t.request(), { email: "kari@acme.no", password: PASSWORD }).expect(403);
  });
});

describe("sessions", () => {
  test("no session → 401", async () => {
    await t.request().get("/api/scenarios").expect(401);
    await t.request().get("/api/auth/me").expect(401);
  });

  test("a forged cookie is rejected", async () => {
    await t.request().get("/api/scenarios").set("Cookie", "term_session=eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.").expect(401);
  });

  test("a disabled user's existing session stops working", async () => {
    const u = await t.user({ company: await t.company() });
    const api = await t.as(u);
    await api.get("/api/scenarios").expect(200);
    await User.updateOne({ _id: u._id }, { $set: { active: false } });
    await api.get("/api/scenarios").expect(401);
  });

  test("signing out everywhere ends all sessions", async () => {
    await t.user({ company: await t.company(), email: "kari@acme.no" });
    const phone = request.agent(t.app);
    const laptop = request.agent(t.app);
    await login(phone, { email: "kari@acme.no", password: PASSWORD }).expect(200);
    await login(laptop, { email: "kari@acme.no", password: PASSWORD }).expect(200);
    await phone.post("/api/auth/logout").send({ everywhere: true }).expect(200);
    await laptop.get("/api/scenarios").expect(401);
  });
});

describe("two-factor authentication", () => {
  test("admins without 2FA must set it up before using the app", async () => {
    await t.user({ role: "admin", company: await t.company(), email: "boss@acme.no" });
    const agent = request.agent(t.app);
    const res = await login(agent, { email: "boss@acme.no", password: PASSWORD }).expect(200);
    assert.equal(res.body.mfaSetupRequired, true);
    await agent.get("/api/auth/me").expect(200); // allowed, to reach the setup page
    const blocked = await agent.get("/api/scenarios").expect(403);
    assert.equal(blocked.body.code, "MFA_SETUP_REQUIRED");
  });

  test("with 2FA on, the password alone isn't enough; a valid code signs in", async () => {
    const secret = generateTotpSecret();
    await t.user({
      role: "admin", company: await t.company(), email: "boss@acme.no",
      twoFactor: { enabled: true, secretEnc: encrypt(secret), recoveryCodeHashes: [], lastUsedStep: 0 },
    });
    const agent = request.agent(t.app);
    const res = await login(agent, { email: "boss@acme.no", password: PASSWORD }).expect(200);
    assert.equal(res.body.requires2fa, true);
    await agent.get("/api/scenarios").expect(401);

    const code = hotp(base32Decode(secret), currentStep());
    await agent.post("/api/auth/2fa/verify").send({ code: code === "000000" ? "111111" : "000000" }).expect(401);
    await agent.post("/api/auth/2fa/verify").send({ code }).expect(200);
    await agent.get("/api/scenarios").expect(200);
  });
});
__TERM_EOF__

mkdir -p "$(dirname 'test/integration/company.test.js')"
cat > 'test/integration/company.test.js' <<'__TERM_EOF__'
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
__TERM_EOF__

mkdir -p "$(dirname 'test/integration/isolation.test.js')"
cat > 'test/integration/isolation.test.js' <<'__TERM_EOF__'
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
__TERM_EOF__

mkdir -p "$(dirname 'test/integration/roles.test.js')"
cat > 'test/integration/roles.test.js' <<'__TERM_EOF__'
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
__TERM_EOF__

mkdir -p "$(dirname 'test/integration/sample.test.js')"
cat > 'test/integration/sample.test.js' <<'__TERM_EOF__'
// test/integration/sample.test.js
// Sample data: created through the same controllers as real input; real companies are never touched.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { eventually, PASSWORD, startApi } from "../helpers/api.js";
import { removeSampleCompanies, seedSampleCompany } from "../../src/lib/sampleCompany.js";
import { Company } from "../../src/models/Company.js";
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
__TERM_EOF__

mkdir -p "$(dirname 'test/integration/users.test.js')"
cat > 'test/integration/users.test.js' <<'__TERM_EOF__'
// test/integration/users.test.js
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startApi } from "../helpers/api.js";

let t, company, api;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(async () => {
  await t.reset();
  company = await t.company();
  api = await t.as(await t.user({ role: "admin", company }));
});

const newUser = (fields) => ({ name: "Kari Nordmann", password: "long-password-1", role: "user", ...fields });

test("a new user signs in with the email and password they were given", async () => {
  await api.post("/api/users").send(newUser({ email: "Kari.Nordmann@Acme.no" })).expect(201);
  await t.request().post("/api/auth/login").send({ email: "kari.nordmann@acme.no", password: "long-password-1" }).expect(200);
});

test("the internal username is made from the email and kept unique", async () => {
  const a = (await api.post("/api/users").send(newUser({ email: "kari.nordmann@acme.no" })).expect(201)).body.user;
  const b = (await api.post("/api/users").send(newUser({ email: "kari.nordmann@other.no" })).expect(201)).body.user;
  const c = (await api.post("/api/users").send(newUser({ email: "o'brien+test@acme.no" })).expect(201)).body.user;
  assert.equal(a.username, "kari.nordmann");
  assert.equal(b.username, "kari.nordmann-2");
  assert.match(c.username, /^[a-z0-9._-]{3,}$/);
});

test("emails are unique", async () => {
  await api.post("/api/users").send(newUser({ email: "kari@acme.no" })).expect(201);
  const res = await api.post("/api/users").send(newUser({ email: "KARI@acme.no" })).expect(409);
  assert.match(res.body.error, /email/);
});

test("passwords need at least 10 characters", async () => {
  await api.post("/api/users").send(newUser({ email: "kari@acme.no", password: "short" })).expect(400);
});

test("changing a user's email changes how they sign in", async () => {
  const u = (await api.post("/api/users").send(newUser({ email: "kari@acme.no" })).expect(201)).body.user;
  await api.patch(`/api/users/${u.id}`).send({ email: "kari@new.no" }).expect(200);
  await t.request().post("/api/auth/login").send({ email: "kari@acme.no", password: "long-password-1" }).expect(401);
  await t.request().post("/api/auth/login").send({ email: "kari@new.no", password: "long-password-1" }).expect(200);
});
__TERM_EOF__

node -e '
const fs = require("fs");
const p = JSON.parse(fs.readFileSync("package.json", "utf8"));
const { test, "test:unit": unit, pretest, ...rest } = p.scripts;
p.scripts = { ...rest, pretest: "node test/helpers/prepare-mongo.js", test, "test:unit": unit };
fs.writeFileSync("package.json", JSON.stringify(p, null, 2) + "\n");
'

echo "Done. Run: npm test"
