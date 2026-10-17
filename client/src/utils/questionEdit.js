// Pure helpers for editing a paper's questions in the preview. Kept free of
// React so the fiddly parts (keeping the correct answer in step with the
// options, moving questions around, recomputing totals) are easy to test.
//
// Every question carries a client-side `_key`. Positions change when
// questions are moved, added or deleted, and a slow "Regenerate" must still
// land on the right question afterwards - so questions are always found by
// key, never by position. The key is stripped before anything is sent out.

export const CHOICE_TYPES = ["mcq", "msq"];
export const isChoice = (type) => CHOICE_TYPES.includes(type);

export const TYPE_CHOICES = [
  { value: "mcq", label: "MCQ (single correct)" },
  { value: "msq", label: "MCQ (multiple correct)" },
  { value: "short", label: "Short answer" },
  { value: "coding", label: "Coding" },
  { value: "error-finding", label: "Error finding" },
];

export const DIFFICULTY_CHOICES = [
  { value: "easy", label: "Easy" },
  { value: "moderate", label: "Medium" },
  { value: "hard", label: "Hard" },
];

let keyCounter = 0;
export function newKey() {
  keyCounter += 1;
  return `q_${Date.now().toString(36)}_${keyCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function withKeys(questions) {
  return (questions || []).map((q) => (q._key ? q : { ...q, _key: newKey() }));
}

export function stripKey(question) {
  // eslint-disable-next-line no-unused-vars
  const { _key, ...rest } = question;
  return rest;
}

const norm = (s) => String(s ?? "").trim();

// ---------- the correct answer(s) of a choice question ----------
// A single-answer question stores the text of the right option. A
// multiple-answer one stores the texts joined by ", " - the same format the
// server grades against.

function answerParts(answer) {
  return norm(answer)
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

export function isCorrectOption(question, optionText) {
  const option = norm(optionText);
  if (!option) return false;
  const answer = norm(question.correctAnswer);
  if (question.type === "msq") {
    // An option that itself contains a comma can't be told apart by splitting.
    return option.includes(",") ? answer.includes(option) : answerParts(answer).includes(option);
  }
  return answer === option;
}

export function correctIndexes(question) {
  return (question.options || []).map((o, i) => (isCorrectOption(question, o) ? i : -1)).filter((i) => i !== -1);
}

function answerFromIndexes(question, options, indexes) {
  const picked = options.filter((o, i) => indexes.includes(i) && norm(o));
  return question.type === "msq" ? picked.join(", ") : picked[0] || "";
}

export function toggleCorrect(question, optionIndex) {
  const options = question.options || [];
  if (!norm(options[optionIndex])) return question; // an empty option can't be the answer
  if (question.type === "mcq") return { ...question, correctAnswer: options[optionIndex] };
  const current = correctIndexes(question);
  const next = current.includes(optionIndex) ? current.filter((i) => i !== optionIndex) : [...current, optionIndex];
  return { ...question, correctAnswer: answerFromIndexes(question, options, next) };
}

// Editing an option's wording must not silently un-mark it as correct.
export function renameOption(question, optionIndex, newText) {
  const wasCorrect = correctIndexes(question);
  const options = (question.options || []).map((o, i) => (i === optionIndex ? newText : o));
  return { ...question, options, correctAnswer: answerFromIndexes(question, options, wasCorrect) };
}

export function addOption(question) {
  return { ...question, options: [...(question.options || []), ""] };
}

export function removeOption(question, optionIndex) {
  const keep = correctIndexes(question)
    .filter((i) => i !== optionIndex)
    .map((i) => (i > optionIndex ? i - 1 : i));
  const options = (question.options || []).filter((_, i) => i !== optionIndex);
  return { ...question, options, correctAnswer: answerFromIndexes(question, options, keep) };
}

// ---------- changing a question's type ----------
export function changeType(question, newType) {
  if (newType === question.type) return question;
  // eslint-disable-next-line no-unused-vars
  const { customPrompt, ...rest } = question; // a hand-changed type is no longer "whatever the custom prompt said"
  const next = { ...rest, type: newType };

  if (isChoice(newType)) {
    const hasOptions = (question.options || []).filter((o) => norm(o)).length >= 2;
    const options = hasOptions ? question.options : ["", "", "", ""];
    // Read the existing answer under the OLD type, then re-express it for the new one:
    // single-answer keeps the first correct option, multiple-answer keeps them all.
    const prior = hasOptions ? correctIndexes(question) : [];
    next.options = options;
    next.correctAnswer = prior.length
      ? answerFromIndexes({ type: newType }, options, newType === "mcq" ? [prior[0]] : prior)
      : "";
  } else {
    next.options = [];
  }
  return next;
}

// ---------- checking a question before it is exported ----------
export function validateQuestion(q) {
  if (!norm(q.text)) return "needs question text.";
  const marks = Number(q.marks);
  if (!(marks > 0)) return "needs marks greater than 0.";
  if (isChoice(q.type)) {
    const filled = (q.options || []).map(norm).filter(Boolean);
    if (filled.length < 2) return "needs at least 2 options.";
    if (new Set(filled.map((o) => o.toLowerCase())).size !== filled.length) return "has two identical options.";
    if (correctIndexes(q).length === 0) {
      return q.type === "msq" ? "needs at least one correct option marked." : "needs its correct option marked.";
    }
  }
  return null;
}

// First problem in the paper as { index, key, message }, or null.
export function validateQuestions(questions) {
  for (let i = 0; i < questions.length; i++) {
    const message = validateQuestion(questions[i]);
    if (message) return { index: i, key: questions[i]._key, message };
  }
  return null;
}

// ---------- adding, deleting, moving ----------
export function blankQuestion(like = {}, type) {
  const t = type || like.type || "mcq";
  const q = {
    _key: newKey(),
    text: "",
    type: t,
    marks: like.marks || 1,
    difficulty: "moderate",
    explanation: "",
    correctAnswer: "",
    options: isChoice(t) ? ["", "", "", ""] : [],
  };
  if (like.section) q.section = like.section; // joins the same section as its neighbour
  return q;
}

export function insertBelow(questions, key) {
  const i = questions.findIndex((q) => q._key === key);
  if (i === -1) return { questions, newKey: null };
  const fresh = blankQuestion(questions[i]);
  const next = [...questions];
  next.splice(i + 1, 0, fresh);
  return { questions: next, newKey: fresh._key };
}

// New question of a chosen type, placed after the last question of that type
// (so it joins that section) or at the end if there is none.
export function addQuestion(questions, type) {
  let at = -1;
  questions.forEach((q, i) => {
    if (q.type === type) at = i;
  });
  const like = questions[at === -1 ? questions.length - 1 : at] || {};
  const fresh = blankQuestion(like, type);
  const next = [...questions];
  next.splice(at === -1 ? questions.length : at + 1, 0, fresh);
  return { questions: next, newKey: fresh._key };
}

// Moving only swaps within a section: pulling a question across a section
// boundary would leave it under the wrong heading on the printed paper.
export function canMove(questions, key, direction) {
  const i = questions.findIndex((q) => q._key === key);
  const j = i + direction;
  if (i === -1 || j < 0 || j >= questions.length) return false;
  return questions[i].section === questions[j].section;
}

export function moveQuestion(questions, key, direction) {
  if (!canMove(questions, key, direction)) return questions;
  const i = questions.findIndex((q) => q._key === key);
  const next = [...questions];
  [next[i], next[i + direction]] = [next[i + direction], next[i]];
  return next;
}

// ---------- totals ----------
// Question count, marks and the per-section counts are all derived from the
// questions themselves, so they can never go stale after an edit.
export function recompute(assessment) {
  const questions = assessment.questions || [];
  const marksOf = (q) => (Number(q.marks) > 0 ? Number(q.marks) : 1);
  const totalMarks = Math.round(questions.reduce((sum, q) => sum + marksOf(q), 0) * 100) / 100;

  const next = { ...assessment, totalQuestions: questions.length, totalMarks };
  if (Array.isArray(assessment.sections)) {
    next.sections = assessment.sections
      .map((s) => ({ ...s, count: questions.filter((q) => q.section === s.label).length }))
      .filter((s) => s.count > 0);
  }
  return next;
}

// What actually gets sent to the server / saved: totals fresh, keys gone,
// marks as real numbers.
export function toPayload(assessment) {
  const fixed = recompute(assessment);
  return {
    ...fixed,
    questions: fixed.questions.map((q) => ({
      ...stripKey(q),
      marks: Number(q.marks) > 0 ? Number(q.marks) : 1,
    })),
  };
}

// ---------- regenerate helpers ----------
export function existingTexts(questions) {
  return questions.map((q) => norm(q.text)).filter(Boolean);
}

// The difficulty a section was set to, so a regenerated question stays at it.
// Returns undefined for "mixed" sections, where the AI decides.
export function sectionDifficulty(assessment, question) {
  const def = (assessment.sections || []).find((s) => s.label === question.section);
  return def && def.difficulty && def.difficulty !== "mixed" ? def.difficulty : undefined;
}
