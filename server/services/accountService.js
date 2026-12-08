/**
 * Creating accounts on someone's behalf (a trainer adding candidates, the
 * Super Admin adding staff), plus the one-time release of the old accounts.
 */
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const validator = require("validator");
const { Users, Meta } = require("../models");
const { roleOf, isSuperAdminEmail, superAdminEmail } = require("../utils/roles");

// Letters and digits that can't be mistaken for each other when read aloud or copied by hand.
const PASSWORD_CHARS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generatePassword(length = 10) {
  let out = "";
  for (let i = 0; i < length; i++) out += PASSWORD_CHARS[crypto.randomInt(PASSWORD_CHARS.length)];
  return out;
}

// Sets a new password: the one given (8+ characters) or a generated one.
// Returns { password } or { error }. Signs the person out everywhere.
async function setPassword(user, chosen) {
  if (chosen !== undefined && chosen !== null && chosen !== "" && String(chosen).length < 8) {
    return { error: "A password needs at least 8 characters." };
  }
  const password = chosen ? String(chosen) : generatePassword();
  Users.update(user._id, {
    password: await bcrypt.hash(password, 10),
    mustChangePassword: true,
    tokenVersion: (user.tokenVersion || 0) + 1,
    failedLoginAttempts: 0,
    lockUntil: null,
  });
  return { password };
}

// A short label like "CAN-7K3Q9X". It is only a label: login is by email.
const ID_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newCandidateId() {
  for (let tries = 0; tries < 50; tries++) {
    let id = "CAN-";
    for (let i = 0; i < 6; i++) id += ID_CHARS[crypto.randomInt(ID_CHARS.length)];
    if (!Users.findOne((u) => u.candidateId === id)) return id;
  }
  throw new Error("Could not make a unique candidate id.");
}

const MAX_NAME = 80;
function cleanName(raw) {
  return String(raw || "").trim().slice(0, MAX_NAME);
}

// Makes one account. Returns { user, password } or { error }.
async function createAccount({ name, email, role, institute = "", password, createdBy = null }) {
  const cleanedName = cleanName(name);
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!cleanedName) return { error: "A name is required." };
  if (!normalizedEmail || !validator.isEmail(normalizedEmail)) return { error: "Please enter a valid email address." };
  if (Users.findOne((u) => u.email === normalizedEmail)) return { error: "An account with this email already exists." };
  if (password !== undefined && password !== "" && String(password).length < 8) {
    return { error: "A password needs at least 8 characters." };
  }
  const plain = password ? String(password) : generatePassword();
  const user = Users.insert({
    name: cleanedName,
    email: normalizedEmail,
    password: await bcrypt.hash(plain, 10),
    mustChangePassword: true,
    institute: String(institute || "").trim().slice(0, 120),
    role,
    ...(role === "candidate" ? { candidateId: newCandidateId() } : {}),
    createdBy,
    isDisabled: false,
    freeGenerationsUsed: 0,
    tokenVersion: 0,
    failedLoginAttempts: 0,
    lockUntil: null,
    // Added by someone who vouches for the address; nothing to verify.
    isEmailVerified: true,
    emailVerificationTokenHash: null,
    emailVerificationExpires: null,
    resetPasswordTokenHash: null,
    resetPasswordExpires: null,
  });
  return { user, password: plain };
}

// ---------- One-time release of the old accounts ----------
// Every account except the Super Admin's is switched off and its email address
// is freed, so the same person can sign up again with that email. Nothing is
// deleted: the original email is kept on the account, and
// scripts/restore-accounts.js puts them all back.
const MIGRATION_KEY = "migrations";
const RELEASE_ID = "release-old-accounts-v1";
const RELEASED_DOMAIN = "released.invalid";

function releaseAccount(user) {
  return Users.update(user._id, {
    releasedEmail: user.email,
    email: `released-${user._id}@${RELEASED_DOMAIN}`.toLowerCase(),
    isDisabled: true,
    releasedAt: new Date().toISOString(),
    tokenVersion: (user.tokenVersion || 0) + 1,
  });
}

function releaseOldAccounts() {
  let released = 0;
  for (const user of Users.find()) {
    if (isSuperAdminEmail(user.email) || user.releasedEmail) continue;
    releaseAccount(user);
    released += 1;
  }
  return released;
}

// Brings back every released account whose email hasn't been taken since.
function restoreAccounts() {
  let restored = 0;
  const skipped = [];
  for (const user of Users.find((u) => u.releasedEmail)) {
    if (Users.findOne((u) => u.email === user.releasedEmail && u._id !== user._id)) {
      skipped.push(user.releasedEmail);
      continue;
    }
    Users.update(user._id, { email: user.releasedEmail, releasedEmail: null, releasedAt: null, isDisabled: false });
    restored += 1;
  }
  return { restored, skipped };
}

// Makes sure the Super Admin's own account exists in that role, if it has signed up already.
function ensureSuperAdmin() {
  const email = superAdminEmail();
  const user = Users.findOne((u) => u.email === email);
  if (user && (user.role !== "super_admin" || user.isDisabled)) {
    Users.update(user._id, { role: "super_admin", isDisabled: false });
    return true;
  }
  return false;
}

// Emergency way back in: if SUPER_ADMIN_PASSWORD is set in the server's
// environment, the Super Admin's password becomes that value at start-up
// (the account is made if it doesn't exist). Remove the variable afterwards.
async function applySuperAdminPassword() {
  const pw = String(process.env.SUPER_ADMIN_PASSWORD || "");
  if (!pw) return null;
  if (pw.length < 8) return "too_short";
  const email = superAdminEmail();
  const user = Users.findOne((u) => u.email === email);
  if (user) {
    await setPassword(user, pw);
    Users.update(user._id, { role: "super_admin", isDisabled: false, mustChangePassword: false });
    return "updated";
  }
  const made = await createAccount({ name: "Super Admin", email, role: "super_admin", password: pw });
  if (made.user) Users.update(made.user._id, { mustChangePassword: false });
  return "created";
}

// Runs once per database, at start-up.
function runStartupTasks() {
  const state = Meta.findOne((m) => m.key === MIGRATION_KEY);
  const done = (state && state.done) || [];
  let released = 0;
  if (!done.includes(RELEASE_ID)) {
    released = releaseOldAccounts();
    const next = [...done, RELEASE_ID];
    if (state) Meta.update(state._id, { done: next });
    else Meta.insert({ key: MIGRATION_KEY, done: next });
  }
  const superFixed = ensureSuperAdmin();
  return { released, superFixed };
}

module.exports = {
  generatePassword,
  setPassword,
  newCandidateId,
  createAccount,
  releaseOldAccounts,
  restoreAccounts,
  ensureSuperAdmin,
  runStartupTasks,
  applySuperAdminPassword,
  roleOf,
};
