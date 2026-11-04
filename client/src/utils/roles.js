// The four kinds of account, as the server names them.
export const ROLE_LABELS = {
  super_admin: "Super Admin",
  admin: "Admin",
  trainer: "Trainer",
  candidate: "Candidate",
};

export const roleLabel = (role) => ROLE_LABELS[role] || "Trainer";

export const isAdminRole = (role) => role === "admin" || role === "super_admin";
export const isCandidateRole = (role) => role === "candidate";

// Where a person lands after logging in.
export function homePath(role) {
  if (role === "candidate") return "/my";
  if (isAdminRole(role)) return "/admin";
  return "/";
}
