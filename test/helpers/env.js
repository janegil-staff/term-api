// test/helpers/env.js
// Test settings. Imported first by the integration helpers, before any app code reads process.env.
process.env.NODE_ENV = "test";
process.env.AUTH_SECRET = "test-secret-that-is-at-least-32-characters-long";
process.env.TWOFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.CORS_ORIGINS = "http://localhost:3000";
delete process.env.PROXY_SECRET; // talk to the API directly, like local development
delete process.env.SAMPLE_DATA_ENABLED;
