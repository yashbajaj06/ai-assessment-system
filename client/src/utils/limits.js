// Mirrors the server's platform-limit check so forms can warn before sending.
// The server is still the authority - this only saves a round trip.
export const DEFAULT_LIMITS = {
  maxQuestionsPerRequest: 100,
  maxSectionsPerRequest: 6,
  allowedCategories: ["technical", "non-technical"],
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Returns a message for the first limit that's exceeded, or null.
export function limitMessage(limits, { category, sectionCount, questionCount }) {
  const l = limits || DEFAULT_LIMITS;
  if (category !== undefined && !l.allowedCategories.includes(category)) {
    return `The ${category} category is currently turned off. Allowed: ${l.allowedCategories.join(" and ")}.`;
  }
  if (sectionCount !== undefined && sectionCount > l.maxSectionsPerRequest) {
    return `This platform allows at most ${plural(l.maxSectionsPerRequest, "section")} per request.`;
  }
  if (questionCount !== undefined && questionCount > l.maxQuestionsPerRequest) {
    return `This platform allows at most ${plural(l.maxQuestionsPerRequest, "question")} per request.`;
  }
  return null;
}

// Keeps the chosen category valid when the allowed set is narrower.
export function pickCategory(current, limits) {
  const l = limits || DEFAULT_LIMITS;
  return l.allowedCategories.includes(current) ? current : l.allowedCategories[0];
}
