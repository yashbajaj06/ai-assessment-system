const bcrypt = require("bcryptjs");
const { Users } = require("../models");
const generateToken = require("../utils/generateToken");
const { isValidSignup } = require("../utils/validators");
const { generateRawToken, hashToken } = require("../utils/tokens");
const captchaService = require("../services/captchaService");
const emailService = require("../services/emailService");
const googleAuth = require("../services/googleAuth");
const { roleOf, isSuperAdminEmail } = require("../utils/roles");

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function toPublicUser(user) {
  const { _id, name, email, institute, isEmailVerified } = user;
  return { id: _id, name, email, role: roleOf(user), candidateId: user.candidateId || null, institute, isEmailVerified: !!isEmailVerified, mustChangePassword: !!user.mustChangePassword };
}

// New accounts are trainers; the Super Admin's address is the one exception.
const newAccountRole = (email) => (isSuperAdminEmail(email) ? "super_admin" : "trainer");

// If the Super Admin's account ever has another role (or was switched off), put it right.
function keepSuperAdmin(user) {
  if (!user || !isSuperAdminEmail(user.email)) return user;
  if (user.role === "super_admin" && !user.isDisabled) return user;
  return Users.update(user._id, { role: "super_admin", isDisabled: false }) || user;
}

function clientUrl() {
  return process.env.CLIENT_URL || "http://localhost:5173";
}

// GET /api/auth/captcha - a lightweight, self-hosted challenge (see
// services/captchaService.js). No third-party account or keys needed.
function getCaptcha(req, res) {
  res.json(captchaService.generateChallenge());
}

// POST /api/auth/signup - always creates role: "user". Admin is never granted here.
// Also fires off (or logs, if no SMTP configured) a verification email -
// the account is usable immediately either way; isEmailVerified is just a
// flag future features can check, not a login gate.
async function signup(req, res, next) {
  try {
    const { name, email, password, institute } = req.body;
    const validationError = isValidSignup({ name, email, password });
    if (validationError) return res.status(400).json({ message: validationError });

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = Users.findOne((u) => u.email === normalizedEmail);
    if (existing) return res.status(409).json({ message: "An account with this email already exists. Log in instead, or use \"Forgot password\" if you don't know the password." });

    const hashed = await bcrypt.hash(password, 10);
    const rawVerifyToken = generateRawToken();
    const user = Users.insert({
      name,
      email: normalizedEmail,
      password: hashed,
      institute: institute || "",
      role: newAccountRole(normalizedEmail),
      isDisabled: false,
      freeGenerationsUsed: 0,
      tokenVersion: 0,
      failedLoginAttempts: 0,
      lockUntil: null,
      isEmailVerified: false,
      emailVerificationTokenHash: hashToken(rawVerifyToken),
      emailVerificationExpires: new Date(Date.now() + VERIFY_TOKEN_TTL_MS).toISOString(),
      resetPasswordTokenHash: null,
      resetPasswordExpires: null,
    });

    emailService
      .sendVerificationEmail(user, `${clientUrl()}/verify-email/${rawVerifyToken}`)
      .catch(() => {}); // delivery failure shouldn't fail signup - the link can always be resent

    const token = generateToken(user);
    res.status(201).json({ token, user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/login - same form for everyone; the role that comes back on
// the token is whatever is stored on that account. Locks the account for
// 15 minutes after 5 consecutive failed attempts (brute-force protection) -
// the lock clears itself automatically on a correct login after it expires.
// What a failed login says must not depend on whether the email has an
// account: the same message, the same lock-out, and (by comparing against a
// dummy hash) about the same time. Failures for emails with no account are
// counted in memory so they lock exactly like real ones.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);
const MAX_GHOSTS = 10000;
const ghosts = new Map(); // email -> { count, lockUntil (ms) }

function lockMessage(lockUntilMs) {
  const minutesLeft = Math.max(1, Math.ceil((lockUntilMs - Date.now()) / 60000));
  return `Too many failed attempts. Try again in ${minutesLeft} minute${minutesLeft !== 1 ? "s" : ""}.`;
}

function ghostRecord(email) {
  const g = ghosts.get(email);
  if (g && g.lockUntil && g.lockUntil < Date.now()) {
    ghosts.delete(email);
    return null;
  }
  return g || null;
}

function noteGhostFailure(email) {
  const g = ghostRecord(email) || { count: 0, lockUntil: null };
  g.count += 1;
  if (g.count >= MAX_FAILED_ATTEMPTS) g.lockUntil = Date.now() + LOCKOUT_DURATION_MS;
  ghosts.delete(email);
  ghosts.set(email, g);
  if (ghosts.size > MAX_GHOSTS) ghosts.delete(ghosts.keys().next().value); // forget the oldest
  return g;
}

async function login(req, res, next) {
  try {
    const { email, password, remember } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }

    // The first box takes an email address or a Candidate ID (like CAN-7K3Q9X).
    const normalizedEmail = email.trim().toLowerCase();
    const wantedId = email.trim().toUpperCase();
    let user = normalizedEmail.includes("@")
      ? Users.findOne((u) => u.email === normalizedEmail)
      : Users.findOne((u) => u.candidateId && u.candidateId === wantedId);
    // An expired lock starts a fresh count, the same as for an email with no account.
    if (user && user.lockUntil && new Date(user.lockUntil).getTime() <= Date.now()) {
      user = Users.update(user._id, { failedLoginAttempts: 0, lockUntil: null }) || user;
    }

    const lockedUntil = user ? (user.lockUntil ? new Date(user.lockUntil).getTime() : 0) : (ghostRecord(normalizedEmail) || {}).lockUntil || 0;
    if (lockedUntil > Date.now()) return res.status(423).json({ message: lockMessage(lockedUntil) });

    // A password pasted with a space at either end still works.
    let match = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
    if (user && !match && password !== password.trim() && password.trim()) match = await bcrypt.compare(password.trim(), user.password);
    if (!user || !match) {
      let lockUntil = 0;
      if (user) {
        const attempts = (user.failedLoginAttempts || 0) + 1;
        const updates = { failedLoginAttempts: attempts };
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          lockUntil = Date.now() + LOCKOUT_DURATION_MS;
          updates.lockUntil = new Date(lockUntil).toISOString();
        }
        Users.update(user._id, updates);
      } else {
        lockUntil = noteGhostFailure(normalizedEmail).lockUntil || 0;
      }
      if (lockUntil) return res.status(423).json({ message: lockMessage(lockUntil) });
      return res.status(401).json({ message: "Invalid email, Candidate ID or password. If someone else created this account for you, ask them to set a new password." });
    }

    user = keepSuperAdmin(user);
    // Only someone who knows the password is told the account is disabled.
    if (user.isDisabled) return res.status(403).json({ message: "This account has been disabled." });

    if (user.failedLoginAttempts || user.lockUntil) {
      Users.update(user._id, { failedLoginAttempts: 0, lockUntil: null });
    }

    const token = generateToken(user, { remember: remember === true });
    res.json({ token, user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
}

// GET /api/auth/config - what the login page needs to know (nothing secret:
// a Google client id is public by design).
function getConfig(req, res) {
  res.json({ googleClientId: googleAuth.isConfigured() ? googleAuth.clientId() : null });
}

// POST /api/auth/google { credential, remember }
// The credential is Google's signed ID token. A matching email logs into the
// existing account (and links it); a new email creates a normal "user"
// account, already verified because Google has verified the address. There
// is no captcha here - Google has already done the human check.
async function googleLogin(req, res, next) {
  try {
    if (!googleAuth.isConfigured()) {
      return res.status(503).json({ message: "Google sign-in isn't set up on this server." });
    }
    const { credential, remember } = req.body || {};
    if (typeof credential !== "string" || !credential || credential.length > 4096) {
      return res.status(400).json({ message: "Google sign-in failed. Please try again." });
    }

    let profile;
    try {
      profile = await googleAuth.verifyCredential(credential);
    } catch {
      return res.status(401).json({ message: "Google sign-in failed. Please try again." });
    }
    profile.email = String(profile.email || "").trim().toLowerCase();
    if (!profile.email || !profile.sub || !profile.emailVerified) {
      return res.status(401).json({ message: "Your Google email address isn't verified." });
    }

    let user = Users.findOne((u) => u.email === profile.email);
    if (user) {
      user = keepSuperAdmin(user);
      if (user.isDisabled) return res.status(403).json({ message: "This account has been disabled." });
      // An email already linked to a different Google account is not taken over.
      if (user.googleId && user.googleId !== profile.sub) {
        return res.status(401).json({ message: "Google sign-in failed. Please try again." });
      }
      user = Users.update(user._id, { googleId: profile.sub, isEmailVerified: true, failedLoginAttempts: 0, lockUntil: null }) || user;
    } else {
      user = Users.insert({
        name: profile.name || profile.email.split("@")[0],
        email: profile.email,
        // Nobody knows this password; "Forgot password" can set a real one later.
        password: await bcrypt.hash(generateRawToken(), 10),
        institute: "",
        role: newAccountRole(profile.email),
        isDisabled: false,
        freeGenerationsUsed: 0,
        tokenVersion: 0,
        failedLoginAttempts: 0,
        lockUntil: null,
        isEmailVerified: true,
        authProvider: "google",
        googleId: profile.sub,
        emailVerificationTokenHash: null,
        emailVerificationExpires: null,
        resetPasswordTokenHash: null,
        resetPasswordExpires: null,
      });
    }

    res.json({ token: generateToken(user, { remember: remember === true }), user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
}

// GET /api/auth/me
async function me(req, res) {
  res.json(toPublicUser(req.user));
}

// PATCH /api/auth/me - update name/institute (email and role are not editable here)
async function updateProfile(req, res, next) {
  try {
    const { name, institute } = req.body;
    const updates = {};
    if (name !== undefined) {
      if (!name.trim() || name.trim().length < 2) {
        return res.status(400).json({ message: "Name must be at least 2 characters." });
      }
      updates.name = name.trim();
    }
    if (institute !== undefined) updates.institute = institute;

    const updated = Users.update(req.user._id, updates);
    res.json(toPublicUser(updated));
  } catch (err) {
    next(err);
  }
}

// PATCH /api/auth/me/password - bumps tokenVersion, which invalidates every
// token issued before this point (anyone logged in elsewhere is signed out).
// A fresh token for THIS session is returned so the current tab doesn't
// also get logged out by its own password change.
async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current and new password are both required." });
    }
    if (typeof newPassword !== "string" || newPassword.length < 8) return res.status(400).json({ message: "New password must be at least 8 characters." });

    const user = Users.findById(req.user._id);
    const match = await bcrypt.compare(currentPassword, user.password);
    if (!match) return res.status(401).json({ message: "Current password is incorrect." });
    if (newPassword === currentPassword) return res.status(400).json({ message: "Choose a password different from the current one." });

    const hashed = await bcrypt.hash(newPassword, 10);
    const updated = Users.update(req.user._id, { password: hashed, mustChangePassword: false, tokenVersion: (user.tokenVersion || 0) + 1 });
    const token = generateToken(updated);
    res.json({ message: "Password updated.", token, user: toPublicUser(updated) });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/me/password-prompt-seen - the one-time "change your password"
// box has been shown (and closed or answered), so it is not shown again.
async function passwordPromptSeen(req, res, next) {
  try {
    const updated = Users.update(req.user._id, { mustChangePassword: false });
    res.json({ user: toPublicUser(updated) });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/forgot-password { email }
// Always replies with the same generic success message whether or not the
// email exists - this is deliberate: it stops the endpoint being usable to
// find out which emails have accounts (a common enumeration vector).
async function forgotPassword(req, res, next) {
  try {
    const email = String((req.body && req.body.email) || "").trim();
    const generic = { message: "If an account exists for that email, a reset link has been sent." };
    if (!email) return res.status(400).json({ message: "Email is required." });

    const user = Users.findOne((u) => u.email === email.toLowerCase());
    if (!user || user.isDisabled) return res.json(generic); // same response either way

    const rawToken = generateRawToken();
    Users.update(user._id, {
      resetPasswordTokenHash: hashToken(rawToken),
      resetPasswordExpires: new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString(),
    });

    await emailService.sendPasswordResetEmail(user, `${clientUrl()}/reset-password/${rawToken}`);
    res.json(generic);
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/reset-password/:token { newPassword }
async function resetPassword(req, res, next) {
  try {
    const { token } = req.params;
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters." });
    }

    const tokenHash = hashToken(token);
    const user = Users.findOne(
      (u) => u.resetPasswordTokenHash === tokenHash && u.resetPasswordExpires && new Date(u.resetPasswordExpires) > new Date()
    );
    if (!user) return res.status(400).json({ message: "This reset link is invalid or has expired." });

    const hashed = await bcrypt.hash(newPassword, 10);
    Users.update(user._id, {
      password: hashed,
      mustChangePassword: false,
      resetPasswordTokenHash: null,
      resetPasswordExpires: null,
      tokenVersion: (user.tokenVersion || 0) + 1, // sign out every existing session, including whoever reset it
      failedLoginAttempts: 0,
      lockUntil: null,
    });

    res.json({ message: "Password reset. Please log in with your new password." });
  } catch (err) {
    next(err);
  }
}

// GET /api/auth/verify-email/:token
async function verifyEmail(req, res, next) {
  try {
    const { token } = req.params;
    const tokenHash = hashToken(token);
    const user = Users.findOne(
      (u) =>
        u.emailVerificationTokenHash === tokenHash &&
        u.emailVerificationExpires &&
        new Date(u.emailVerificationExpires) > new Date()
    );
    if (!user) return res.status(400).json({ message: "This verification link is invalid or has expired." });

    Users.update(user._id, { isEmailVerified: true, emailVerificationTokenHash: null, emailVerificationExpires: null });
    res.json({ message: "Email verified." });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/resend-verification - logged-in only, so it can't be used
// to spam arbitrary addresses.
async function resendVerification(req, res, next) {
  try {
    const user = Users.findById(req.user._id);
    if (user.isEmailVerified) return res.json({ message: "Your email is already verified." });

    const rawToken = generateRawToken();
    Users.update(user._id, {
      emailVerificationTokenHash: hashToken(rawToken),
      emailVerificationExpires: new Date(Date.now() + VERIFY_TOKEN_TTL_MS).toISOString(),
    });

    await emailService.sendVerificationEmail(user, `${clientUrl()}/verify-email/${rawToken}`);
    res.json({ message: "Verification email sent." });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCaptcha,
  signup,
  login,
  me,
  updateProfile,
  changePassword,
  passwordPromptSeen,
  getConfig,
  googleLogin,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerification,
};
