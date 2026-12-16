// test/integration/invites.test.js
// New users get an email: an invitation to choose a password, or "your account is ready".
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { startApi } from "../helpers/api.js";
import { outbox } from "../../src/lib/mailer.js";
import { User } from "../../src/models/User.js";

let t, company, admin, api;
before(async () => (t = await startApi()));
after(() => t?.stop()); // t is unset if MongoDB failed to start
beforeEach(async () => {
  await t.reset();
  outbox.length = 0;
  company = await t.company({ name: "Acme AS" });
  admin = await t.user({ role: "admin", company, name: "Ingrid Admin" });
  api = await t.as(admin);
});
afterEach(() => delete process.env.MAIL_FAIL);

const invite = (fields = {}) => api.post("/api/users").send({ name: "Kari Nordmann", email: "kari@acme.no", role: "user", ...fields });
const tokenFrom = (mail) => new URL(mail.text.match(/https?:\/\/\S+\/invite\?token=\S+/)[0]).searchParams.get("token");
const signIn = (password, email = "kari@acme.no") => t.request().post("/api/auth/login").send({ email, password });

describe("adding a user without a password", () => {
  test("emails an invitation to the address from the form", async () => {
    const res = await invite().expect(201);
    assert.deepEqual(res.body.email, { kind: "invite", to: "kari@acme.no", sent: true });
    assert.equal(res.body.user.invitePending, true);
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].to, "kari@acme.no");
    assert.match(outbox[0].subject, /invited to TERM \(Acme AS\)/);
    assert.match(outbox[0].text, /Ingrid Admin has created a TERM account for you at Acme AS/);
    assert.match(outbox[0].text, /http:\/\/localhost:3000\/invite\?token=/);
    assert.ok(outbox[0].html.includes("Choose your password"));
  });

  test("the user can't sign in before choosing a password", async () => {
    await invite().expect(201);
    await signIn("").expect(400);
    await signIn("anything-at-all").expect(401);
  });

  test("the link greets them, sets the password once, and then they can sign in", async () => {
    await invite().expect(201);
    const token = tokenFrom(outbox[0]);

    const check = await t.request().post("/api/auth/invite/check").send({ token }).expect(200);
    assert.deepEqual(check.body, { name: "Kari Nordmann", email: "kari@acme.no", company: "Acme AS" });

    await t.request().post("/api/auth/invite/accept").send({ token, password: "short" }).expect(400);
    await t.request().post("/api/auth/invite/accept").send({ token, password: "my-own-password" }).expect(200);
    await signIn("my-own-password").expect(200);

    // used up
    await t.request().post("/api/auth/invite/check").send({ token }).expect(400);
    await t.request().post("/api/auth/invite/accept").send({ token, password: "another-password" }).expect(400);
    const user = (await api.get("/api/users").expect(200)).body.users.find((u) => u.email === "kari@acme.no");
    assert.equal(user.invitePending, false);
  });

  test("an expired link doesn't work", async () => {
    await invite().expect(201);
    await User.updateOne({ email: "kari@acme.no" }, { $set: { "invite.expiresAt": new Date(Date.now() - 1000) } });
    const res = await t.request().post("/api/auth/invite/check").send({ token: tokenFrom(outbox[0]) }).expect(400);
    assert.equal(res.body.code, "INVITE_INVALID");
    const user = (await api.get("/api/users")).body.users.find((u) => u.email === "kari@acme.no");
    assert.equal(user.inviteExpired, true);
  });

  test("a made-up token doesn't work", async () => {
    await invite().expect(201);
    await t.request().post("/api/auth/invite/check").send({ token: "x".repeat(43) }).expect(400);
  });

  test("a disabled user's link doesn't work", async () => {
    const id = (await invite().expect(201)).body.user.id;
    await api.patch(`/api/users/${id}`).send({ active: false }).expect(200);
    await t.request().post("/api/auth/invite/check").send({ token: tokenFrom(outbox[0]) }).expect(400);
  });

  test("names are escaped in the email", async () => {
    await invite({ name: "<script>alert(1)</script>" }).expect(201);
    assert.ok(!outbox[0].html.includes("<script>"));
    assert.ok(outbox[0].html.includes("&lt;script&gt;"));
  });
});

describe("resending an invitation", () => {
  test("sends a new link and the old one stops working", async () => {
    const id = (await invite().expect(201)).body.user.id;
    const first = tokenFrom(outbox[0]);
    const res = await api.post(`/api/users/${id}/invite`).expect(200);
    assert.equal(res.body.email.sent, true);
    const second = tokenFrom(outbox[1]);
    assert.notEqual(first, second);
    await t.request().post("/api/auth/invite/check").send({ token: first }).expect(400);
    await t.request().post("/api/auth/invite/check").send({ token: second }).expect(200);
  });

  test("isn't possible once they've chosen a password", async () => {
    const id = (await invite().expect(201)).body.user.id;
    await t.request().post("/api/auth/invite/accept").send({ token: tokenFrom(outbox[0]), password: "my-own-password" }).expect(200);
    await api.post(`/api/users/${id}/invite`).expect(409);
  });

  test("isn't possible for users in another company", async () => {
    const id = (await invite().expect(201)).body.user.id;
    const other = await t.as(await t.user({ role: "admin", company: await t.company() }));
    await other.post(`/api/users/${id}/invite`).expect(404);
  });
});

describe("adding a user with a password", () => {
  test("emails that the account is ready, without the password", async () => {
    const res = await invite({ password: "admin-chose-this" }).expect(201);
    assert.equal(res.body.email.kind, "welcome");
    assert.equal(res.body.user.invitePending, false);
    assert.match(outbox[0].subject, /account is ready/);
    assert.ok(!outbox[0].text.includes("admin-chose-this"));
    assert.ok(!outbox[0].html.includes("admin-chose-this"));
    assert.ok(!outbox[0].text.includes("/invite?token="));
    await signIn("admin-chose-this").expect(200);
  });

  test("an admin setting a password cancels a pending invitation", async () => {
    const id = (await invite().expect(201)).body.user.id;
    await api.patch(`/api/users/${id}`).send({ password: "admin-chose-this" }).expect(200);
    await t.request().post("/api/auth/invite/check").send({ token: tokenFrom(outbox[0]) }).expect(400);
    await signIn("admin-chose-this").expect(200);
  });
});

describe("when the email can't be sent", () => {
  test("the user is still created and the reason is returned", async () => {
    process.env.MAIL_FAIL = "Domain not verified";
    const res = await invite().expect(201);
    assert.deepEqual(res.body.email, { kind: "invite", to: "kari@acme.no", sent: false, error: "Domain not verified" });
    assert.ok(await User.exists({ email: "kari@acme.no" }));
  });
});
