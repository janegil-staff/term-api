// src/config/env.js
const list = (v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProd: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGODB_URI,
  // Browser origins allowed to make state-changing calls, e.g. https://term-web.vercel.app
  corsOrigins: list(process.env.CORS_ORIGINS ?? "http://localhost:3000"),
  // Shared with term-web. When set, only requests forwarded by term-web are accepted.
  proxySecret: process.env.PROXY_SECRET || null,
  trustProxy: process.env.TRUST_PROXY ?? "loopback, linklocal, uniquelocal",
  // Email (Resend). Without RESEND_API_KEY emails are only logged.
  resendApiKey: process.env.RESEND_API_KEY || null,
  mailFrom: process.env.MAIL_FROM || "TERM <onboarding@resend.dev>",
  // The web app's address, used for links in emails, e.g. https://term-web-one.vercel.app
  appUrl: (process.env.APP_URL || list(process.env.CORS_ORIGINS ?? "http://localhost:3000")[0] || "http://localhost:3000").replace(/\/$/, ""),
};

export function assertEnv() {
  const required = ["MONGODB_URI", "AUTH_SECRET", "TWOFA_ENCRYPTION_KEY"];
  if (env.isProd) required.push("PROXY_SECRET", "CORS_ORIGINS");
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  if (process.env.AUTH_SECRET.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  if (Buffer.from(process.env.TWOFA_ENCRYPTION_KEY, "base64").length !== 32) {
    throw new Error("TWOFA_ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
  }
  if (env.proxySecret && env.proxySecret.length < 32) throw new Error("PROXY_SECRET must be at least 32 characters");
}
