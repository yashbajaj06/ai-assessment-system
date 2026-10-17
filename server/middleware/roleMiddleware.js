// Runs AFTER requireAuth. Rejects with 403 if the authenticated user's role
// stored on their token/record isn't "admin" - a client token can never pass this,
// even if it guesses the admin route URL directly.
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access required." });
  }
  next();
}

module.exports = { requireAdmin };
