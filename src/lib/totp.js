// src/lib/totp.js
// RFC 6238 TOTP (SHA-1, 6 digits, 30 s) — compatible with Google Authenticator,
// Microsoft Authenticator, 1Password, Authy, etc. No third-party dependency.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD = 30;
const DIGITS = 6;

export function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input) {
  const clean = String(input).toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32 character");
    value = ((value << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(key, counter, digits = DIGITS) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", key).update(msg).digest();
  const offset = h[h.length - 1] & 0x0f;
  const bin =
    ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function currentStep(now = Date.now()) {
  return Math.floor(now / 1000 / PERIOD);
}

export function generateTotpSecret() {
  return base32Encode(randomBytes(20)); // 160-bit secret
}

/**
 * Verifies a 6-digit code, allowing ±1 time step of clock drift.
 * Returns the matched step (store it as lastUsedStep) or null.
 * Codes from a step <= lastUsedStep are rejected to prevent replay.
 */
export function verifyTotp(token, secretBase32, lastUsedStep = 0, now = Date.now()) {
  const code = String(token ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secretBase32);
  const step = currentStep(now);
  for (const delta of [0, -1, 1]) {
    const s = step + delta;
    if (s <= lastUsedStep) continue;
    const expected = hotp(key, s);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return s;
  }
  return null;
}

export function otpauthUri(account, secretBase32) {
  const issuer = process.env.TOTP_ISSUER || "TERM";
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(PERIOD),
  });
  return `otpauth://totp/${label}?${params}`;
}

export async function otpauthQrDataUrl(uri) {
  return QRCode.toDataURL(uri, { margin: 1, width: 220 });
}
