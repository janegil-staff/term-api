// src/lib/emails.js
// Email texts. Each returns { subject, html, text }; html uses inline styles for mail clients.

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function layout({ heading, paragraphs, button, footer }) {
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden">
        <tr><td style="background:#0f2547;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:600">TERM</td></tr>
        <tr><td style="padding:28px">
          <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${esc(heading)}</h1>
          ${paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155">${p}</p>`).join("\n          ")}
          ${button ? `<p style="margin:24px 0"><a href="${esc(button.href)}" style="display:inline-block;background:#1e5aa8;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">${esc(button.label)}</a></p>
          <p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:#64748b">If the button doesn't work, copy this address into your browser:<br><span style="word-break:break-all">${esc(button.href)}</span></p>` : ""}
          ${footer ? `<p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#64748b">${footer}</p>` : ""}
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12px;color:#94a3b8">Total Enterprise Risk Manager</p>
    </td></tr>
  </table>
</body></html>`;
  return html;
}

const strip = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** For a new user without a password: a one-time link to choose one. */
export function inviteEmail({ name, invitedBy, company, link, expiresDays }) {
  const where = company ? ` at ${esc(company)}` : "";
  const paragraphs = [
    `Hi ${esc(name)},`,
    `${esc(invitedBy)} has created a TERM account for you${where}. TERM is where your organisation manages its risks, incidents and risk financing.`,
    `Choose a password to get started. You'll sign in with this email address.`,
  ];
  const footer = `The link works once and expires in ${expiresDays} days. If you weren't expecting this email, you can ignore it.`;
  return {
    subject: `You've been invited to TERM${company ? ` (${company})` : ""}`,
    html: layout({ heading: "Welcome to TERM", paragraphs, button: { href: link, label: "Choose your password" }, footer }),
    text: [...paragraphs.map(strip), "", `Choose your password: ${link}`, "", strip(footer)].join("\n"),
  };
}

/** For a new user whose password the admin set: the account is ready, the admin gives them the password. */
export function welcomeEmail({ name, invitedBy, company, signInUrl, email }) {
  const where = company ? ` at ${esc(company)}` : "";
  const paragraphs = [
    `Hi ${esc(name)},`,
    `${esc(invitedBy)} has created a TERM account for you${where}.`,
    `Sign in with <strong>${esc(email)}</strong> and the password ${esc(invitedBy)} gives you. For your security, the password is never sent by email.`,
  ];
  const footer = "If you weren't expecting this email, please tell your TERM administrator.";
  return {
    subject: `Your TERM account is ready${company ? ` (${company})` : ""}`,
    html: layout({ heading: "Your account is ready", paragraphs, button: { href: signInUrl, label: "Sign in to TERM" }, footer }),
    text: [...paragraphs.map(strip), "", `Sign in: ${signInUrl}`, "", footer].join("\n"),
  };
}

/** "Forgot password?": a one-time link to choose a new password. */
export function passwordResetEmail({ name, link, minutes }) {
  const paragraphs = [
    `Hi ${esc(name)},`,
    "Someone asked to reset the password for your TERM account. If it was you, choose a new password below.",
  ];
  const footer = `The link works once and expires in ${minutes} minutes. If you didn't ask for this, you can ignore this email — your password hasn't changed.`;
  return {
    subject: "Reset your TERM password",
    html: layout({ heading: "Reset your password", paragraphs, button: { href: link, label: "Choose a new password" }, footer }),
    text: [...paragraphs.map(strip), "", `Choose a new password: ${link}`, "", strip(footer)].join("\n"),
  };
}

/** Sent after the password was changed with a reset link. */
export function passwordChangedEmail({ name, email, signInUrl }) {
  const paragraphs = [
    `Hi ${esc(name)},`,
    `The password for your TERM account (${esc(email)}) was just changed, and you were signed out on all devices.`,
    "If this wasn't you, contact your TERM administrator straight away.",
  ];
  return {
    subject: "Your TERM password was changed",
    html: layout({ heading: "Password changed", paragraphs, button: { href: signInUrl, label: "Sign in to TERM" } }),
    text: [...paragraphs.map(strip), "", `Sign in: ${signInUrl}`].join("\n"),
  };
}
