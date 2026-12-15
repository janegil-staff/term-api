// src/lib/crypto.js
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function encryptionKey() {
  const raw = process.env.TWOFA_ENCRYPTION_KEY;
  if (!raw) throw new Error("TWOFA_ENCRYPTION_KEY is not set");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("TWOFA_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return key;
}

/** AES-256-GCM. Output: iv.tag.ciphertext (base64 parts). */
export function encrypt(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ct].map((b) => b.toString("base64")).join(".");
}

export function decrypt(payload) {
  const [iv, tag, ct] = payload.split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

/** Recovery codes look like "a1b2c-3d4e5" (10 hex chars, 40 bits each). */
export function generateRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const hex = randomBytes(5).toString("hex");
    return `${hex.slice(0, 5)}-${hex.slice(5)}`;
  });
}

export function normalizeRecoveryCode(code) {
  return String(code).toLowerCase().replace(/[^a-f0-9]/g, "");
}

export function hashRecoveryCode(code) {
  return sha256(normalizeRecoveryCode(code));
}
