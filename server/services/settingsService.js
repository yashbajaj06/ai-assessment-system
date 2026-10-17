/**
 * settingsService.js
 * Platform-wide settings an admin can change at runtime. Stored in the JSON
 * database (so they survive restarts and are part of the admin backup) and
 * enforced by the generation and manual-build endpoints.
 *
 * Only the keys in SCHEMA are ever read or written - anything else in a
 * request is ignored - and every value is validated before it is stored.
 * The hard limits below are the ceiling: an admin can lower what the app
 * allows, never raise it past what the code was built to handle.
 */
const { Settings } = require("../models");

const KEY = "platform";
const VALID_CATEGORIES = ["technical", "non-technical"];
const HARD_MAX_QUESTIONS = 150; // same ceiling isValidGenerationRequest enforces
const HARD_MAX_SECTIONS = 20;

const DEFAULTS = Object.freeze({
  maxQuestionsPerRequest: 100,
  maxSectionsPerRequest: 6,
  allowedCategories: [...VALID_CATEGORIES],
});

function isIntInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

// Per-field validation shared by update() and the read-time repair below.
const SCHEMA = {
  maxQuestionsPerRequest: {
    check: (v) => isIntInRange(v, 1, HARD_MAX_QUESTIONS),
    message: `Max questions per request must be a whole number from 1 to ${HARD_MAX_QUESTIONS}.`,
  },
  maxSectionsPerRequest: {
    check: (v) => isIntInRange(v, 1, HARD_MAX_SECTIONS),
    message: `Max sections per request must be a whole number from 1 to ${HARD_MAX_SECTIONS}.`,
  },
  allowedCategories: {
    check: (v) =>
      Array.isArray(v) && v.length > 0 && v.every((c) => VALID_CATEGORIES.includes(c)) && new Set(v).size === v.length,
    message: "Allowed categories must include at least one of: technical, non-technical.",
  },
};

function stored() {
  return Settings.findOne((s) => s.key === KEY);
}

// Current settings: defaults, overlaid with whatever is stored. A stored
// value that fails validation (e.g. the file was hand-edited) falls back to
// the default for that field only, so a bad value can never lock people out.
function getSettings() {
  const doc = stored();
  const values = (doc && doc.values) || {};
  const out = {};
  for (const field of Object.keys(SCHEMA)) {
    const candidate = values[field];
    out[field] = SCHEMA[field].check(candidate) ? candidate : DEFAULTS[field];
  }
  return { ...out, allowedCategories: [...out.allowedCategories] };
}

// Validates and saves a partial update. Returns { settings } or { error }.
function updateSettings(input, adminId) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "Settings must be an object." };
  }
  const changes = {};
  for (const field of Object.keys(SCHEMA)) {
    if (input[field] === undefined) continue;
    if (!SCHEMA[field].check(input[field])) return { error: SCHEMA[field].message };
    changes[field] = input[field];
  }
  if (Object.keys(changes).length === 0) return { error: "No valid settings were provided." };

  const merged = { ...getSettings(), ...changes };
  const doc = stored();
  const record = { key: KEY, values: merged, updatedBy: adminId || null };
  if (doc) Settings.update(doc._id, record);
  else Settings.insert(record);
  return { settings: getSettings() };
}

// Checks a generation / manual-build request against the current limits.
// Returns an error message, or null when it's allowed.
function checkLimits({ category, sectionCount, questionCount }) {
  const s = getSettings();
  if (category !== undefined && !s.allowedCategories.includes(category)) {
    const names = s.allowedCategories.join(" and ");
    return `The ${category} category is currently turned off. Allowed: ${names}.`;
  }
  if (sectionCount !== undefined && sectionCount > s.maxSectionsPerRequest) {
    return `This platform allows at most ${s.maxSectionsPerRequest} section${s.maxSectionsPerRequest === 1 ? "" : "s"} per request.`;
  }
  if (questionCount !== undefined && questionCount > s.maxQuestionsPerRequest) {
    return `This platform allows at most ${s.maxQuestionsPerRequest} question${s.maxQuestionsPerRequest === 1 ? "" : "s"} per request.`;
  }
  return null;
}

// What anyone (including guests) may see, so forms can match the limits.
function publicSettings() {
  return getSettings();
}

module.exports = {
  DEFAULTS,
  VALID_CATEGORIES,
  HARD_MAX_QUESTIONS,
  HARD_MAX_SECTIONS,
  getSettings,
  updateSettings,
  checkLimits,
  publicSettings,
};
