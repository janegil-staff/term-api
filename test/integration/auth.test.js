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
    assert.equal(res.body.mfaSetupRequired, true); // every role needs 2FA now
    await agent.get("/api/auth/me").expect(200);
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
  test("regular users without 2FA must set it up too", async () => {
    await t.user({ role: "user", company: await t.company(), email: "kari@acme.no" });
    const agent = request.agent(t.app);
    const res = await login(agent, { email: "kari@acme.no", password: PASSWORD }).expect(200);
    assert.equal(res.body.mfaSetupRequired, true);
    const blocked = await agent.get("/api/scenarios").expect(403);
    assert.equal(blocked.body.code, "MFA_SETUP_REQUIRED");
  });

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
