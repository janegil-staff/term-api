// test/integration/forgot-password.test.js
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { PASSWORD, startApi } from "../helpers/api.js";
import { outbox } from "../../src/lib/mailer.js";
import { encrypt } from "../../src/lib/crypto.js";
import { generateTotpSecret } from "../../src/lib/totp.js";
import { User } from "../../src/models/User.js";

let t, company;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(async () => {
  await t.reset();
  outbox.length = 0;
  company = await t.company({ name: "Acme AS" });
});

const forgot = (email) => t.request().post("/api/auth/forgot").send({ email });
const tokenFrom = (mail) => new URL(mail.text.match(/https?:\/\/\S+\/reset-password\?token=\S+/)[0]).searchParams.get("token");
const signIn = (email, password) => t.request().post("/api/auth/login").send({ email, password });

describe("asking for a reset link", () => {
  test("emails a link to the account's address", async () => {
    await t.user({ company, email: "kari@acme.no", name: "Kari" });
    const res = await forgot("Kari@Acme.no ").expect(200);
    assert.deepEqual(res.body, { ok: true });
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].to, "kari@acme.no");
    assert.equal(outbox[0].subject, "Reset your TERM password");
    assert.match(outbox[0].text, /http:\/\/localhost:3000\/reset-password\?token=/);
  });

  test("gives the same answer for an unknown email, and sends nothing", async () => {
    const res = await forgot("nobody@acme.no").expect(200);
    assert.deepEqual(res.body, { ok: true });
    assert.equal(outbox.length, 0);
  });

  test("sends nothing to disabled users or disabled companies", async () => {
    await t.user({ company, email: "off@acme.no", active: false });
    await t.user({ company: await t.company({ active: false }), email: "closed@acme.no" });
    await forgot("off@acme.no").expect(200);
    await forgot("closed@acme.no").expect(200);
    assert.equal(outbox.length, 0);
  });

  test("sends at most one email a minute", async () => {
    await t.user({ company, email: "kari@acme.no" });
    await forgot("kari@acme.no").expect(200);
    await forgot("kari@acme.no").expect(200);
    assert.equal(outbox.length, 1);
  });

  test("someone who never chose a password gets a fresh invitation instead", async () => {
    const api = await t.as(await t.user({ role: "admin", company }));
    await api.post("/api/users").send({ name: "Ola", email: "ola@acme.no", role: "user" }).expect(201);
    await User.updateOne({ email: "ola@acme.no" }, { $set: { "invite.sentAt": new Date(Date.now() - 10 * 60_000) } });
    outbox.length = 0;
    await forgot("ola@acme.no").expect(200);
    assert.equal(outbox.length, 1);
    assert.match(outbox[0].text, /\/invite\?token=/);
  });
});

describe("using the link", () => {
  test("sets a new password once; the old one stops working", async () => {
    await t.user({ company, email: "kari@acme.no", name: "Kari" });
    await forgot("kari@acme.no");
    const token = tokenFrom(outbox[0]);

    const check = await t.request().post("/api/auth/reset/check").send({ token }).expect(200);
    assert.deepEqual(check.body, { name: "Kari", email: "kari@acme.no" });

    await t.request().post("/api/auth/reset/accept").send({ token, password: "short" }).expect(400);
    await t.request().post("/api/auth/reset/accept").send({ token, password: "brand-new-password" }).expect(200);
    await signIn("kari@acme.no", PASSWORD).expect(401);
    await signIn("kari@acme.no", "brand-new-password").expect(200);

    await t.request().post("/api/auth/reset/accept").send({ token, password: "another-password" }).expect(400);
    assert.equal(outbox.at(-1).subject, "Your TERM password was changed");
  });

  test("signs out every existing session", async () => {
    await t.user({ company, email: "kari@acme.no" });
    const laptop = request.agent(t.app);
    await laptop.post("/api/auth/login").send({ email: "kari@acme.no", password: PASSWORD }).expect(200);
    await forgot("kari@acme.no");
    await t.request().post("/api/auth/reset/accept").send({ token: tokenFrom(outbox[0]), password: "brand-new-password" }).expect(200);
    await laptop.get("/api/scenarios").expect(401);
  });

  test("unlocks an account locked by wrong passwords", async () => {
    await t.user({ company, email: "kari@acme.no" });
    for (let i = 0; i < 5; i++) await signIn("kari@acme.no", "wrong-password");
    await signIn("kari@acme.no", PASSWORD).expect(423);
    await forgot("kari@acme.no");
    await t.request().post("/api/auth/reset/accept").send({ token: tokenFrom(outbox[0]), password: "brand-new-password" }).expect(200);
    await signIn("kari@acme.no", "brand-new-password").expect(200);
  });

  test("doesn't skip two-factor authentication", async () => {
    await t.user({
      role: "admin", company, email: "boss@acme.no",
      twoFactor: { enabled: true, secretEnc: encrypt(generateTotpSecret()), recoveryCodeHashes: [], lastUsedStep: 0 },
    });
    await forgot("boss@acme.no");
    await t.request().post("/api/auth/reset/accept").send({ token: tokenFrom(outbox[0]), password: "brand-new-password" }).expect(200);
    const res = await signIn("boss@acme.no", "brand-new-password").expect(200);
    assert.equal(res.body.requires2fa, true);
  });

  test("expires after an hour", async () => {
    await t.user({ company, email: "kari@acme.no" });
    await forgot("kari@acme.no");
    await User.updateOne({ email: "kari@acme.no" }, { $set: { "passwordReset.expiresAt": new Date(Date.now() - 1000) } });
    const res = await t.request().post("/api/auth/reset/check").send({ token: tokenFrom(outbox[0]) }).expect(400);
    assert.equal(res.body.code, "RESET_INVALID");
  });

  test("a newer link replaces the older one", async () => {
    await t.user({ company, email: "kari@acme.no" });
    await forgot("kari@acme.no");
    await User.updateOne({ email: "kari@acme.no" }, { $set: { "passwordReset.sentAt": new Date(Date.now() - 2 * 60_000) } });
    await forgot("kari@acme.no");
    assert.equal(outbox.length, 2);
    await t.request().post("/api/auth/reset/check").send({ token: tokenFrom(outbox[0]) }).expect(400);
    await t.request().post("/api/auth/reset/check").send({ token: tokenFrom(outbox[1]) }).expect(200);
  });

  test("stops working if the user is disabled after asking", async () => {
    await t.user({ company, email: "kari@acme.no" });
    await forgot("kari@acme.no");
    await User.updateOne({ email: "kari@acme.no" }, { $set: { active: false } });
    await t.request().post("/api/auth/reset/accept").send({ token: tokenFrom(outbox[0]), password: "brand-new-password" }).expect(400);
  });

  test("a reset link can't be used as an invitation link", async () => {
    await t.user({ company, email: "kari@acme.no" });
    await forgot("kari@acme.no");
    await t.request().post("/api/auth/invite/check").send({ token: tokenFrom(outbox[0]) }).expect(400);
  });
});

describe("rate limit", () => {
  test("the form is limited to 30 tries per 15 minutes from one address", async () => {
    process.env.TEST_RATE_LIMITS = "1";
    try {
      const statuses = [];
      for (let i = 0; i < 31; i++) statuses.push((await forgot(`x${i}@acme.no`)).status);
      assert.equal(statuses.filter((s) => s === 200).length, 30);
      assert.equal(statuses.at(-1), 429);
    } finally {
      delete process.env.TEST_RATE_LIMITS;
    }
  });
});
