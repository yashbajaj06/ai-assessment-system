const validator = require("validator");
const { SECTION_TYPES, DIFFICULTIES } = require("./sectionTypes");

function isValidSignup({ name, email, password }) {
  if (!name || name.trim().length < 2) return "Name must be at least 2 characters.";
  if (!email || !validator.isEmail(email)) return "A valid email is required.";
  if (!password || password.length < 6) return "Password must be at least 6 characters.";
  return null;
}

// A "section" is one block of the paper: a question type, how many
// questions of that type, and how many marks each is worth. Marks come
// from the section, never from a question's difficulty.
function isValidGenerationRequest({ topic, category, sections }) {
  if (!topic || !topic.trim()) return "Topic is required.";
  if (!["technical", "non-technical"].includes(category)) {
    return "Category must be technical or non-technical.";
  }
  if (!Array.isArray(sections) || sections.length === 0) {
    return "Add at least one section with a question type, count, and marks.";
  }

  let totalCount = 0;
  for (const s of sections) {
    if (!SECTION_TYPES.includes(s.type)) return `Unknown question type "${s.type}" in a section.`;
    if (s.type === "custom" && (!s.customPrompt || !s.customPrompt.trim())) {
      return "Describe what you want for the custom question section.";
    }
    // Optional - sections sent without one (older clients) mean "mixed".
    if (s.difficulty !== undefined && !DIFFICULTIES.includes(s.difficulty)) {
      return `Unknown difficulty "${s.difficulty}" in a section.`;
    }
    const count = Number(s.count);
    if (!count || count < 1) return "Every section needs at least 1 question.";
    if (count > 50) return "A single section is capped at 50 questions.";
    const marks = Number(s.marksPerQuestion);
    if (!marks || marks <= 0) return "Every section needs marks per question greater than 0.";
    totalCount += count;
  }
  if (totalCount > 150) return "Total questions across all sections is capped at 150.";
  return null;
}

module.exports = { isValidSignup, isValidGenerationRequest };
