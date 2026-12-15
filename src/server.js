// src/server.js
import { createApp } from "./app.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { assertEnv, env } from "./config/env.js";

assertEnv();
await connectDB(env.mongoUri);
console.log("MongoDB connected");

const server = createApp().listen(env.port, () => {
  console.log(`TERM API listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await disconnectDB();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
