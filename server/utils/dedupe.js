// Catches near-identical questions. This is a safety net, not the main
// defence: the main defence is telling the AI which questions already exist
// so it writes about different concepts (see aiService.js). Word-overlap
// can catch a question that was repeated almost word for word; it cannot
// tell that two differently worded questions test the same idea, which is
// why the AI is also given the existing list.

const STOP_WORDS = new Set([
  "the", "and", "for", "are", "was", "were", "with", "that", "this", "these", "those", "which", "what", "when",
  "where", "who", "how", "why", "does", "did", "has", "have", "had", "can", "will", "would", "should", "could",
  "from", "into", "than", "then", "its", "their", "there", "following", "best", "most", "main", "primary",
  "following", "statement", "statements", "true", "false", "correct", "incorrect", "describes", "describe",
  "example", "used", "using", "use", "not", "all", "any", "one", "two", "each", "about", "between", "following",
]);

function tokenSet(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  );
}

function isNearDuplicate(a, b) {
  const ta = tokenSet(a);
  const tb = tokenSet(b);
  if (ta.size === 0 || tb.size === 0) return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

  let shared = 0;
  for (const w of ta) if (tb.has(w)) shared++;
  const union = ta.size + tb.size - shared;
  const jaccard = shared / union;
  const overlap = shared / Math.min(ta.size, tb.size);

  // Very similar wording overall, or one question is almost entirely
  // contained inside the other. Both rules need enough text to judge - two
  // short questions that merely share a template ("Which is an example of
  // an X method?") are different questions, not repeats.
  const smaller = Math.min(ta.size, tb.size);
  return (smaller >= 3 && jaccard >= 0.65) || (smaller >= 4 && overlap >= 0.85);
}

// Indexes of questions in `questions` that repeat something in
// `existingTexts` or repeat an EARLIER question in the same list.
function findDuplicateIndexes(questions, existingTexts = []) {
  const dupes = [];
  questions.forEach((q, i) => {
    const text = q && q.text;
    if (!text) return;
    const clash =
      existingTexts.some((t) => isNearDuplicate(text, t)) ||
      questions.slice(0, i).some((earlier) => earlier && earlier.text && isNearDuplicate(text, earlier.text));
    if (clash) dupes.push(i);
  });
  return dupes;
}

// Shortens existing questions to a prompt-friendly list. Long coding
// problems are cut to their first line - enough to name the idea.
function trimForPrompt(texts, { max = 100, perItem = 160 } = {}) {
  return (texts || [])
    .filter((t) => typeof t === "string" && t.trim())
    .slice(-max)
    .map((t) => {
      const firstLine = t.trim().split("\n")[0].trim();
      return firstLine.length > perItem ? `${firstLine.slice(0, perItem)}…` : firstLine;
    });
}

module.exports = { isNearDuplicate, findDuplicateIndexes, trimForPrompt };
