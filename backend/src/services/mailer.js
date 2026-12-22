/**
 * Outgoing email, over plain SMTP. Configured by SMTP_HOST, SMTP_PORT,
 * SMTP_USER, SMTP_PASS and MAIL_FROM — with any of the first, second-last and
 * last missing, `configured()` is false and nothing is ever sent.
 */
const configured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.MAIL_FROM);

let transport;
function getTransport() {
  // Required on first use so a server without the package (or without SMTP) still starts.
  const nodemailer = require("nodemailer");
  const port = Number(process.env.SMTP_PORT) || 587;
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transport;
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Sends one email; rejects if the mail server does. `html` is `text` with formatting, already cleaned. */
function sendMail({ to, subject, text, html: formatted }) {
  const message = formatted ? `<div>${formatted}</div>` : `<div style="white-space:pre-wrap">${escapeHtml(text)}</div>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1c1006"><h2 style="margin:0 0 12px;font-size:17px">${escapeHtml(subject)}</h2>${message}<p style="margin-top:24px;color:#8a7a68;font-size:12px">Sent from Sparkle</p></div>`;
  return getTransport().sendMail({ from: process.env.MAIL_FROM, to, subject, text, html });
}

module.exports = { configured, sendMail };
