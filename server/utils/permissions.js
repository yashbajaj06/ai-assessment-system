/**
 * Who may create and manage whom.
 *
 *   super_admin  creates and manages super admins, admins, trainers, candidates
 *   admin        creates and manages trainers and candidates
 *   trainer      creates and manages the candidates they made
 *
 * Nobody manages themselves here (that is the Profile page), and the main
 * Super Admin (SUPER_ADMIN_EMAIL) can't be edited, disabled or deleted by anyone.
 */
const { roleOf, isSuperAdminEmail } = require("./roles");

const CREATES = {
  super_admin: ["super_admin", "admin", "trainer", "candidate"],
  admin: ["trainer", "candidate"],
  trainer: ["candidate"],
  candidate: [],
};

const rolesCreatableBy = (actor) => CREATES[roleOf(actor)] || [];
const canCreate = (actor, role) => rolesCreatableBy(actor).includes(role);

function canManage(actor, target) {
  if (!actor || !target || actor._id === target._id) return false;
  if (isSuperAdminEmail(target.email) || target.releasedEmail) return false;
  const role = roleOf(target);
  const mine = roleOf(actor);
  if (mine === "super_admin") return true;
  if (mine === "admin") return role === "trainer" || role === "candidate";
  if (mine === "trainer") return role === "candidate" && target.createdBy === actor._id;
  return false;
}

module.exports = { rolesCreatableBy, canCreate, canManage };
