// test/helpers/api.js
// A real MongoDB (in memory) and the real Express app for integration tests.
//
//   const t = await startApi();            in before()
//   await t.reset();                       in beforeEach() — empties every collection
//   const kari = await t.user({ role: "user", company });
//   await t.as(kari).get("/api/scenarios").expect(200);
//   await t.stop();                        in after()
//
// MongoDB is downloaded automatically the first time (cached afterwards).
// Set MONGOMS_SYSTEM_BINARY to use a mongod you already have.
import "./env.js";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { SESSION_COOKIE, signSession } from "../../src/lib/session-token.js";
import { Company } from "../../src/models/Company.js";
import { User } from "../../src/models/User.js";

export const PASSWORD = "correct-horse-battery";
let counter = 0;

export async function startApi() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "term-test" });
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes())); // unique indexes, like production
  const app = createApp();
  const passwordHash = await bcrypt.hash(PASSWORD, 4); // low cost keeps tests fast

  const t = {
    app,
    request: () => request(app),

    async reset() {
      await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
    },

    async stop() {
      await mongoose.disconnect();
      await mongod.stop();
    },

    company(fields = {}) {
      return Company.create({ name: `Company ${++counter}`, maxUsers: 20, ...fields });
    },

    /** Creates a user; `company` is required for everyone but superadmins. */
    user({ role = "user", company = null, email, name, ...rest } = {}) {
      const n = ++counter;
      return User.create({
        name: name ?? `Person ${n}`,
        username: `person${n}`,
        email: email ?? `person${n}@test.no`,
        passwordHash,
        role,
        company: company?._id ?? company,
        ...rest,
      });
    },

    /**
     * A client signed in as `user`: `const api = await t.as(kari); await api.get(path)`.
     * `mfa: false` acts like a session that hasn't passed 2FA yet.
     */
    async as(user, { mfa = true } = {}) {
      const token = await signSession({ sub: String(user._id), role: user.role, mfa, tv: user.tokenVersion ?? 0 });
      const cookie = `${SESSION_COOKIE}=${token}`;
      const call = (method) => (path) => request(app)[method](path).set("Cookie", cookie);
      return { get: call("get"), post: call("post"), put: call("put"), patch: call("patch"), delete: call("delete") };
    },
  };
  return t;
}

/** Waits until `check()` returns something truthy (for background jobs). */
export async function eventually(check, { timeout = 30_000, every = 100 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("Timed out waiting");
    await new Promise((r) => setTimeout(r, every));
  }
}
