const { isSuperAdmin, isAdminOrAbove, canTeach } = require("../utils/roles");
const { attachUserIfPresent } = require("./authMiddleware");

// These run AFTER requireAuth. A client token can never pass them, even if it
// guesses a URL directly.
function requireAdmin(req, res, next) {
  if (!req.user || !isAdminOrAbove(req.user)) {
    return res.status(403).json({ message: "Admin access required." });
  }
  next();
}

function requireSuperAdmin(req, res, next) {
  if (!req.user || !isSuperAdmin(req.user)) {
    return res.status(403).json({ message: "Only the Super Admin can do this." });
  }
  next();
}

// Trainers, admins and the super admin. Candidates are turned away.
function requireTeacher(req, res, next) {
  if (!canTeach(req.user)) {
    return res.status(403).json({ message: "Candidates can't use this part of the app." });
  }
  next();
}

// Put on a whole router: a signed-in candidate may only use the paths that
// start with one of `allowedPrefixes` (the shared assessment link). Everyone
// else, including guests, passes straight through.
function keepCandidatesOut(allowedPrefixes = []) {
  return async (req, res, next) => {
    if (allowedPrefixes.some((p) => req.path.startsWith(p))) return next();
    await attachUserIfPresent(req, res, () => {});
    if (req.user && !canTeach(req.user)) {
      return res.status(403).json({ message: "Candidates can't use this part of the app." });
    }
    next();
  };
}

module.exports = { requireAdmin, requireSuperAdmin, requireTeacher, keepCandidatesOut };
