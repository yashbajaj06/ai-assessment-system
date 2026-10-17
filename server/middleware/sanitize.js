/**
 * Strips keys like "__proto__", "constructor", "prototype", or anything
 * starting with "$" from request bodies before they reach a controller.
 * Nothing in this app passes user input into a database query language
 * that would allow classic NoSQL injection, but a crafted body could still
 * attempt prototype pollution against plain object merges (e.g. the admin
 * settings endpoint, which spreads req.body directly) - this closes that off
 * generically for every route rather than patching each handler.
 */
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value && typeof value === "object") {
    const clean = {};
    for (const key of Object.keys(value)) {
      if (DANGEROUS_KEYS.has(key) || key.startsWith("$")) continue;
      clean[key] = sanitizeValue(value[key]);
    }
    return clean;
  }
  return value;
}

function sanitizeBody(req, res, next) {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  next();
}

module.exports = sanitizeBody;
