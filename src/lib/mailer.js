// src/lib/mailer.js
// Sends email through Resend (https://resend.com). Never throws: returns { sent, id?, error? }
// so a failed email doesn't undo the action that triggered it.
//
//   RESEND_API_KEY   from resend.com → API Keys
//   MAIL_FROM        a sender on a domain verified in Resend, e.g. "TERM <no-reply@qupda.com>"
//
// Without RESEND_API_KEY (local development) emails are written to the console instead.
// In tests they are collected in `outbox`.
import { env } from "../config/env.js";

export const outbox = [];

export async function sendMail({ to, subject, html, text }) {
  if (env.nodeEnv === "test") {
    if (process.env.MAIL_FAIL) return { sent: false, error: process.env.MAIL_FAIL };
    outbox.push({ to, subject, html, text });
    return { sent: true, id: `test-${outbox.length}` };
  }

  if (!env.resendApiKey) {
    console.info(`[mail] RESEND_API_KEY isn't set, so this email was not sent:\nTo: ${to}\nSubject: ${subject}\n\n${text}\n`);
    return { sent: false, error: "Email isn't set up on the server (RESEND_API_KEY is missing)" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.mailFrom, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[mail] Resend refused the email to ${to}:`, res.status, data);
      return { sent: false, error: data.message || `The email service answered ${res.status}` };
    }
    return { sent: true, id: data.id };
  } catch (err) {
    console.error(`[mail] Couldn't reach Resend for ${to}:`, err);
    return { sent: false, error: "Couldn't reach the email service" };
  }
}
