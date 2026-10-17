/**
 * emailService.js
 * Sends real emails via SMTP if configured (SMTP_HOST/SMTP_USER/SMTP_PASS
 * in .env). If not configured, falls back to logging the email to the
 * server console instead - same pattern as aiService's mock fallback: the
 * app is fully usable in dev/demo mode without any paid service, and the
 * reset/verification link is still right there in the terminal.
 *
 * Controllers call these as `emailService.sendX(...)` (not destructured) so
 * tests can monkey-patch the exported functions to capture what would have
 * been sent, without needing a real mailbox.
 */

const nodemailer = require("nodemailer");
const logger = require("../utils/logger");

function isConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

async function send({ to, subject, text, html, attachments }) {
  const from = process.env.EMAIL_FROM || "AI Assessment System <no-reply@example.com>";

  if (!isConfigured()) {
    logger.info(`[email - console fallback, no SMTP configured] To: ${to} | Subject: ${subject}`, { body: text });
    return { delivered: false, mode: "console" };
  }

  try {
    await getTransporter().sendMail({ from, to, subject, text, html, attachments });
    return { delivered: true, mode: "smtp" };
  } catch (err) {
    // Never let an email provider outage break the request itself - log it
    // and fall back to console so the link is still recoverable.
    logger.error("SMTP send failed, falling back to console log", { message: err.message });
    logger.info(`[email - SMTP failed, see link below] To: ${to} | Subject: ${subject}`, { body: text });
    return { delivered: false, mode: "console-fallback" };
  }
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const emailService = {
  isConfigured,

  // Result e-mail with the marksheet PDF attached. `pdf` is a Buffer.
  sendMarksheetEmail({ to, name, topic, score, totalMarks, percentage, pending, pdf, filename }) {
    const line = `You scored ${score} out of ${totalMarks} (${percentage}%).`;
    const note = pending ? " Some written answers are still waiting to be marked, so this score may change." : "";
    return send({
      to,
      subject: `Your marksheet - ${topic}`,
      text: `Hi ${name || "there"},\n\nThanks for taking "${topic}". ${line}${note}\n\nYour marksheet is attached as a PDF.`,
      html: `<p>Hi ${esc(name || "there")},</p><p>Thanks for taking "${esc(topic)}". ${esc(line)}${esc(note)}</p><p>Your marksheet is attached as a PDF.</p>`,
      attachments: [{ filename, content: pdf, contentType: "application/pdf" }],
    });
  },

  sendPasswordResetEmail(user, resetUrl) {
    return send({
      to: user.email,
      subject: "Reset your password",
      text: `Hi ${user.name},\n\nSomeone requested a password reset for your account. If this was you, reset your password here:\n${resetUrl}\n\nThis link expires in 1 hour. If you didn't request this, you can safely ignore this email.`,
      html: `<p>Hi ${user.name},</p><p>Someone requested a password reset for your account. If this was you, reset your password here:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>`,
    });
  },

  sendVerificationEmail(user, verifyUrl) {
    return send({
      to: user.email,
      subject: "Verify your email",
      text: `Hi ${user.name},\n\nWelcome! Please verify your email address:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
      html: `<p>Hi ${user.name},</p><p>Welcome! Please verify your email address:</p><p><a href="${verifyUrl}">${verifyUrl}</a></p><p>This link expires in 24 hours.</p>`,
    });
  },
};

module.exports = emailService;
