const rateLimit = require("express-rate-limit");

// The general API limiter (applied in server.js) is a broad safety net.
// These are tighter, purpose-specific limits for the two kinds of routes
// that actually need them: auth endpoints (brute-force / account
// enumeration) and AI generation (real cost per call, both in money and
// in provider rate limits).

// Tests make far more login calls than a real visitor; they skip these limits
// unless a test switches them on with TEST_RATE_LIMITS=1.
const skipInTests = () => process.env.NODE_ENV === "test" && !process.env.TEST_RATE_LIMITS;

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // Covers signup, login, forgot/reset-password, and resend-verification
  // combined. Kept generous rather than razor-tight because this app's
  // realistic deployment (a college, a shared classroom network) can put
  // many legitimate users behind one IP/NAT - the per-account lockout
  // after 5 wrong passwords is the real brute-force defense; this is a
  // broader backstop against scripted abuse, not the primary control.
  max: 40,
  skip: skipInTests,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Please wait a few minutes and try again." },
});

// Issuing a math challenge is cheap and isn't itself a brute-force vector -
// the actual protection is on login/signup. Sharing authLimiter's bucket
// would mean every retry (refetch challenge + resubmit) burns two slots,
// unfairly tightening the effective limit for someone just mistyping a
// password a few times.
const captchaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  skip: skipInTests,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Please wait a few minutes and try again." },
});

const generationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many generation requests. Please wait a few minutes and try again." },
});

module.exports = { authLimiter, generationLimiter, captchaLimiter };
