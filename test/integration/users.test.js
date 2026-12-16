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
