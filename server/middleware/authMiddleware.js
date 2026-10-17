const jwt = require("jsonwebtoken");
const { Users } = require("../models");

// Verifies the JWT if present and attaches req.user. Does NOT reject guests -
// guests are allowed to generate/download, they just don't get save/history.
async function attachUserIfPresent(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.split(" ")[1] : null;
    if (!token) {
      req.user = null;
      return next();
    }
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = Users.findById(decoded.id);
    if (!user || user.isDisabled) {
      req.user = null;
      return next();
    }
    // A password change bumps tokenVersion server-side - any token issued
    // before that change carries the old version and is rejected here,
    // forcing a fresh login everywhere it was used.
    if ((decoded.tokenVersion || 0) !== (user.tokenVersion || 0)) {
      req.user = null;
      return next();
    }
    req.user = user;
    next();
  } catch (err) {
    req.user = null;
    next();
  }
}

// Rejects the request outright if there is no valid, logged-in user.
async function requireAuth(req, res, next) {
  await attachUserIfPresent(req, res, () => {});
  if (!req.user) {
    return res.status(401).json({ message: "Please log in to continue." });
  }
  next();
}

module.exports = { attachUserIfPresent, requireAuth };
