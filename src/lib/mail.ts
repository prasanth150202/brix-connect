import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { Whitelabel } from "./tenant";

type Mail = { to: string; subject: string; text: string; html?: string };

let transport: Transporter | null = null;

function getTransport() {
  if (!process.env.SMTP_HOST) return null;
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transport;
}

/**
 * Send an email on behalf of a white-label. Without SMTP configured (local dev)
 * the message is printed to the server console instead.
 */
export async function sendMail(wl: Whitelabel, mail: Mail): Promise<void> {
  const t = getTransport();
  if (!t) {
    if (process.env.NODE_ENV === "production") throw new Error("SMTP is not configured");
    console.log(`\n[mail:dev] to=${mail.to} subject="${mail.subject}"\n${mail.text}\n`);
    return;
  }
  await t.sendMail({
    from: `"${wl.name}" <${process.env.SMTP_FROM}>`,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  });
}
