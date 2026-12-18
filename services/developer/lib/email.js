// Developer service outbound mail. Small local copy of the main mailer's
// transport rules (SMTP or sendmail, test-domain skip, mail log in the
// service store), without the main app's departments and lockdowns.
import { pushId } from "./store.js";
import { newId } from "./http.js";

const FROM = process.env.MAIL_FROM || "Altradits Developer <hello@altradits.com>";
const TEST_DOMAIN = /@(?:[^@\s]+\.)?(?:example\.(?:com|org|net)|[^@\s]+\.(?:test|invalid|example|localhost))\s*$/i;

let transport;
export function setMailer(t) { transport = t; } // tests

async function mailer() {
  if (transport !== undefined) return transport;
  transport = null;
  if (process.env.SMTP_HOST || process.env.EMAIL_TRANSPORT === "sendmail") {
    const { default: nodemailer } = await import("nodemailer");
    transport = process.env.SMTP_HOST
      ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 465, secure: (Number(process.env.SMTP_PORT) || 465) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } })
      : nodemailer.createTransport({ sendmail: true, newline: "unix", path: process.env.SENDMAIL_PATH || "/usr/sbin/sendmail" });
  }
  return transport;
}

export async function sendEmail({ to, subject, text, kind = "wallet" }) {
  const isTestDomain = process.env.NODE_ENV === "production" && TEST_DOMAIN.test(String(to || ""));
  const loggedText = kind === "wallet" ? String(text).replace(/([?&]t=)[\w-]{20,}/g, "$1(redacted)") : text;
  const fromDomain = (String(FROM).match(/@([A-Za-z0-9.-]+\.[A-Za-z]{2,})>?$/) || [])[1] || "altradits.com";
  const messageId = `<${newId(12)}@${fromDomain}>`;
  let result = { skipped: true };
  const tx = await mailer();
  if (tx && !isTestDomain) {
    const info = await tx.sendMail({ from: FROM, to, subject, text, messageId });
    result = { accepted: info?.accepted || [to] };
  }
  try {
    await pushId("mail-log", { to, subject, text: loggedText, kind, at: new Date().toISOString(), messageId, result });
  } catch { /* the log never blocks the mail */ }
  return result;
}
