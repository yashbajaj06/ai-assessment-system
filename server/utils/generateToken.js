const jwt = require("jsonwebtoken");

// tokenVersion is bumped on password change, so every token issued before
// that change stops being accepted (authMiddleware checks it matches the
// user's current value) - a real "log out everywhere" effect without
// needing a server-side session store.
//
// `remember` is the login page's "Remember me": true keeps the session for 30
// days, false for one day (the browser also drops it when it is closed).
// Leave it out for the default lifetime (used after signup).
function generateToken(user, { remember } = {}) {
  let expiresIn = process.env.JWT_EXPIRES_IN || "7d";
  if (remember === true) expiresIn = process.env.JWT_REMEMBER_EXPIRES_IN || "30d";
  else if (remember === false) expiresIn = "1d";
  return jwt.sign({ id: user._id, role: user.role, tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn });
}

module.exports = generateToken;
