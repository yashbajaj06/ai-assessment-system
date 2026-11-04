/**
 * The four kinds of account.
 *
 *   super_admin  controls the whole application
 *   admin        looks after the platform with limited powers (no settings, backup or roles)
 *   trainer      creates batches and candidates, assigns candidates to batches and assessments to batches
 *   candidate    a student: sees only the assessments given to them and their results
 *
 * Accounts made before roles existed have role "user" (a teacher). They are
 * treated as trainers, so nothing stored needs rewriting.
 */
const ROLES = ["super_admin", "admin", "trainer", "candidate"];

// The one address that is always the Super Admin. Can be changed with SUPER_ADMIN_EMAIL.
function superAdminEmail() {
  return String(process.env.SUPER_ADMIN_EMAIL || "yashkumarbajaj06@gmail.com").trim().toLowerCase();
}

const isSuperAdminEmail = (email) => String(email || "").trim().toLowerCase() === superAdminEmail();

function roleOf(user) {
  const r = user && user.role;
  if (r === "user") return "trainer";
  return ROLES.includes(r) ? r : "trainer";
}

const isSuperAdmin = (user) => roleOf(user) === "super_admin";
const isAdminOrAbove = (user) => ["super_admin", "admin"].includes(roleOf(user));
const isCandidate = (user) => roleOf(user) === "candidate";
// Anyone who may build assessments and run batches.
const canTeach = (user) => !!user && roleOf(user) !== "candidate";

module.exports = { ROLES, superAdminEmail, isSuperAdminEmail, roleOf, isSuperAdmin, isAdminOrAbove, isCandidate, canTeach };
