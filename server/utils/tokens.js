const crypto = require("crypto");

// Generates a high-entropy one-time token. The RAW token goes out in the
// email link; only its SHA-256 hash is ever stored server-side (plain
// crypto hashing is fine here, not bcrypt - this is a random 32-byte value
// the user never chooses, not a password, so there's nothing to defend
// against a fast hash for).
function generateRawToken() {
  return crypto.randomBytes(32).toString("hex");
}

function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

module.exports = { generateRawToken, hashToken };
