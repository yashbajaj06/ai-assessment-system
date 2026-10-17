/**
 * captchaService.js
 * A small self-hosted CAPTCHA: a simple arithmetic challenge, issued with a
 * short-lived id, answer stored server-side (hashed) so the client never
 * sees it. Not as strong as a hosted service like reCAPTCHA/hCaptcha, but
 * those need a site key + secret key from a third-party account this app
 * doesn't have (the same reason the AI providers needed real keys supplied
 * before they could be wired in) - this needs nothing to configure and
 * still stops the large majority of scripted signup/login bots, which
 * don't bother solving per-request challenges for a small self-hosted app.
 *
 * Swap-in note: if real reCAPTCHA/hCaptcha keys are ever added, only
 * middleware/captcha.js needs to change - routes and controllers call
 * requireCaptcha() either way.
 */

const crypto = require("crypto");
const { hashToken } = require("../utils/tokens");

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const challenges = new Map(); // id -> { answerHash, expiresAt }

// Sweep expired challenges periodically so the in-memory map doesn't grow
// unbounded if challenges are requested but never answered.
setInterval(() => {
  const now = Date.now();
  for (const [id, c] of challenges) {
    if (c.expiresAt < now) challenges.delete(id);
  }
}, 60 * 1000).unref();

function generateChallenge() {
  let a = Math.floor(Math.random() * 9) + 1;
  let b = Math.floor(Math.random() * 9) + 1;
  const useAddition = Math.random() < 0.5;
  // Never a negative answer: phone number keypads have no minus sign.
  if (!useAddition && b > a) [a, b] = [b, a];
  const answer = useAddition ? a + b : a - b;
  const question = useAddition ? `What is ${a} + ${b}?` : `What is ${a} - ${b}?`;

  const id = crypto.randomBytes(16).toString("hex");
  challenges.set(id, { answerHash: hashToken(String(answer)), expiresAt: Date.now() + CHALLENGE_TTL_MS });
  return { captchaId: id, question };
}

// One-shot: a challenge is consumed (correct or not) the first time it's
// checked, so the same question can't be brute-forced by retrying answers.
function verifyChallenge(captchaId, answer) {
  if (!captchaId || answer === undefined || answer === null) return false;
  const challenge = challenges.get(captchaId);
  challenges.delete(captchaId);
  if (!challenge || challenge.expiresAt < Date.now()) return false;
  return hashToken(String(answer).trim()) === challenge.answerHash;
}

module.exports = { generateChallenge, verifyChallenge };
