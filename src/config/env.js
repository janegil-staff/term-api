// src/config/env.js
const list = (v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProd: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGODB_URI,
  // Browser origins allowed to call the API (the Next.js app), e.g. https://term.swissnor.com
  corsOrigins: list(process.env.CORS_ORIGINS ?? "http://localhost:3000"),
  // Number of proxy hops in front of the API (Next.js rewrite + load balancer) — needed for real client IPs
  trustProxy: process.env.TRUST_PROXY ?? "loopback, linklocal, uniquelocal",
};

export function assertEnv() {
  const missing = ["MONGODB_URI", "AUTH_SECRET", "TWOFA_ENCRYPTION_KEY"].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  if (process.env.AUTH_SECRET.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  if (Buffer.from(process.env.TWOFA_ENCRYPTION_KEY, "base64").length !== 32) {
    throw new Error("TWOFA_ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
  }
}
