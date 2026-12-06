/**
 * attemptScoring.js
 * Pure scoring for an online attempt - no database, no request objects - so
 * every rule here is covered by plain unit tests.
 *
 * How a paper is marked:
 *  - MCQ and multiple-correct MCQ are marked automatically. A correct answer
 *    earns the question's marks; a wrong one loses the negative-marking value
 *    (when that is switched on); an unanswered one scores zero, never a loss.
 *  - Everything else (short answer, coding, error-finding) needs a teacher.
 *    An answered one stays "pending" until graded; a blank one is simply 0.
 *  - The final score is never below zero, however much is lost to negative
 *    marking.
 *
 * An attempt keeps a snapshot, one entry per question, taken at submit time:
 *   { questionId, type, marks, auto, answered, correct, awarded }
 * `awarded` is null while a written answer waits for a teacher. Scores are
 * always recomputed from that snapshot, so later edits to a question (or an
 * admin removing it) can't silently change what a student already got.
 */

const codeLanguages = require("../utils/codeLanguages");

const AUTO_TYPES = new Set(["mcq", "msq"]);

const round2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s === null || s === undefined ? "" : s).trim();
const marksOf = (q) => (Number(q.marks) > 0 ? Number(q.marks) : 1);

// "Option A, Option C" -> ["Option A", "Option C"], sorted so order never matters.
function answerParts(str) {
  return norm(str)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

const isAutoType = (type) => AUTO_TYPES.has(type);

function isAnswered(question, answer) {
  return question.type === "msq" ? answerParts(answer).length > 0 : norm(answer) !== "";
}

function isCorrect(question, answer) {
  if (question.type === "mcq") {
    const right = norm(question.correctAnswer);
    return right !== "" && norm(answer) === right;
  }
  const right = answerParts(question.correctAnswer);
  const given = answerParts(answer);
  return right.length > 0 && right.length === given.length && right.every((r, i) => r === given[i]);
}

// Points lost for one wrong answer. Anything that isn't a positive number
// (or negative marking switched off) means no penalty.
function penaltyOf(negativeMarking) {
  if (!negativeMarking || !negativeMarking.enabled) return 0;
  const v = Number(negativeMarking.value);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Marks one submission.
 * @param {{questions: object[], answers: {questionId: string, answer: string}[], negativeMarking?: object, codeResults?: Record<string,{passed:number,total:number}>}} input
 * @returns the per-question snapshot (see top of file)
 */
function gradeAttempt({ questions, answers = [], negativeMarking, codeResults = {} }) {
  const given = new Map();
  for (const a of answers) {
    if (a && typeof a.questionId === "string") given.set(a.questionId, a.answer);
  }
  const penalty = penaltyOf(negativeMarking);

  return questions.map((q) => {
    const marks = marksOf(q);
    const auto = isAutoType(q.type);
    const answered = isAnswered(q, given.get(q._id));
    const entry = { questionId: q._id, type: q.type, marks, auto, answered };

    if (auto) {
      if (!answered) return { ...entry, correct: null, awarded: 0 };
      const correct = isCorrect(q, given.get(q._id));
      return { ...entry, correct, awarded: correct ? marks : penalty ? -penalty : 0 };
    }
    if (!answered) return { ...entry, correct: null, awarded: 0 };

    // A coding question that was run against test cases earns marks in
    // proportion to the tests passed. If it couldn't be run, a teacher decides.
    const run = codeResults && codeResults[q._id];
    if (run && Number.isFinite(run.total) && run.total > 0 && Number.isFinite(run.passed)) {
      return {
        ...entry,
        correct: null,
        awarded: round2((marks * run.passed) / run.total),
        codeRun: { passed: run.passed, total: run.total },
      };
    }
    // Written answer: a teacher decides. Nothing written means nothing to grade.
    return { ...entry, correct: null, awarded: null };
  });
}

/**
 * Totals for a snapshot.
 * score         final score, floored at 0
 * rawScore      before the floor (can be negative)
 * pendingCount  written answers still waiting for a teacher
 * pendingMarks  the marks those answers are worth
 */
function summarize(perQuestion) {
  let totalMarks = 0;
  let autoScore = 0;
  let manualScore = 0;
  let pendingCount = 0;
  let pendingMarks = 0;

  for (const e of perQuestion) {
    totalMarks += e.marks;
    if (e.auto) autoScore += e.awarded || 0;
    else if (e.awarded === null) {
      pendingCount += 1;
      pendingMarks += e.marks;
    } else manualScore += e.awarded;
  }

  const rawScore = round2(autoScore + manualScore);
  const score = Math.max(0, rawScore);
  totalMarks = round2(totalMarks);
  return {
    score,
    rawScore,
    autoScore: round2(autoScore),
    manualScore: round2(manualScore),
    totalMarks,
    percentage: totalMarks > 0 ? Math.round((score / totalMarks) * 1000) / 10 : 0,
    pendingCount,
    pendingMarks: round2(pendingMarks),
  };
}

/**
 * Applies a teacher's marks to a snapshot.
 * @param {object[]} perQuestion
 * @param {Record<string, number|null>} marksByQuestion  null clears a grade
 * @returns {{perQuestion: object[]} | {error: string}}
 */
function applyManualMarks(perQuestion, marksByQuestion) {
  if (!marksByQuestion || typeof marksByQuestion !== "object" || Array.isArray(marksByQuestion)) {
    return { error: "marks must be an object of questionId -> marks." };
  }
  const next = perQuestion.map((e) => ({ ...e }));
  const byId = new Map(next.map((e) => [e.questionId, e]));

  // An auto-marked question keeps the mark the system gave it (autoAwarded) so
  // the teacher can always go back to it.
  const restoreAuto = (entry) => {
    if (!entry.overridden) return;
    entry.awarded = entry.autoAwarded;
    delete entry.overridden;
    delete entry.autoAwarded;
  };

  for (const [questionId, value] of Object.entries(marksByQuestion)) {
    const entry = byId.get(questionId);
    if (!entry) return { error: "One of the questions isn't part of this attempt." };
    if (!entry.answered) return { error: "A question left blank has nothing to grade." };

    if (value === null) {
      if (entry.auto) restoreAuto(entry);
      else entry.awarded = null;
      continue;
    }
    if (typeof value !== "number" && typeof value !== "string") return { error: "Marks must be a number." };
    if (typeof value === "string" && value.trim() === "") return { error: "Marks must be a number." };
    const n = Number(value);
    if (!Number.isFinite(n)) return { error: "Marks must be a number." };
    if (n < 0 || n > entry.marks) return { error: `Marks must be between 0 and ${entry.marks}.` };
    const mark = round2(n);

    if (entry.auto) {
      // The teacher may overrule the automatic mark. Sending the same mark again changes nothing.
      const original = entry.overridden ? entry.autoAwarded : entry.awarded;
      if (mark === round2(entry.awarded)) continue;
      if (mark === original) {
        restoreAuto(entry);
        continue;
      }
      entry.autoAwarded = original;
      entry.overridden = true;
      entry.awarded = mark;
      continue;
    }
    entry.awarded = mark;
  }
  return { perQuestion: next };
}

const MAX_FEEDBACK = 1000;
function applyFeedback(perQuestion, feedbackByQuestion) {
  if (feedbackByQuestion === undefined || feedbackByQuestion === null) return { perQuestion };
  if (typeof feedbackByQuestion !== "object" || Array.isArray(feedbackByQuestion)) {
    return { error: "feedback must be an object of questionId -> text." };
  }
  const next = perQuestion.map((e) => ({ ...e }));
  const byId = new Map(next.map((e) => [e.questionId, e]));
  for (const [questionId, value] of Object.entries(feedbackByQuestion)) {
    const entry = byId.get(questionId);
    if (!entry) return { error: "One of the questions isn't part of this attempt." };
    const text = String(value === null || value === undefined ? "" : value).trim().slice(0, MAX_FEEDBACK);
    if (text) entry.feedback = text;
    else delete entry.feedback;
  }
  return { perQuestion: next };
}

// What a question's row should say: correct / wrong / unanswered / pending / graded.
function statusOf(entry) {
  if (!entry.answered) return "unanswered";
  if (entry.auto) return entry.correct ? "correct" : "wrong";
  return entry.awarded === null ? "pending" : "graded";
}

/**
 * Per-question rows for the review screens.
 * `includeAnswers` adds the correct answer and explanation - the owner always
 * sees them; students only when the owner allows a review.
 */
function buildReview({ perQuestion, questions, answers = [], includeAnswers }) {
  const given = new Map(answers.map((a) => [a.questionId, a.answer]));
  const languageOf = new Map(answers.filter((a) => a.language).map((a) => [a.questionId, a.language]));
  const live = new Map(questions.map((q) => [q._id, q]));

  return perQuestion.map((entry, i) => {
    const q = live.get(entry.questionId) || {};
    const row = {
      questionId: entry.questionId,
      number: i + 1,
      section: q.section || "",
      text: q.text || "(question no longer available)",
      type: entry.type,
      options: Array.isArray(q.options) ? q.options : [],
      marks: entry.marks,
      auto: entry.auto,
      yourAnswer: entry.type === "coding" ? String(given.get(entry.questionId) || "").replace(/\s+$/, "") : norm(given.get(entry.questionId)),
      language: entry.type === "coding" ? codeLanguages.languageOrDefault(languageOf.get(entry.questionId)) : undefined,
      status: statusOf(entry),
      awarded: entry.awarded,
      codeRun: entry.codeRun || null,
      overridden: !!entry.overridden,
      feedback: entry.feedback || "",
    };
    if (includeAnswers) {
      row.correctAnswer = q.correctAnswer || "";
      row.explanation = q.explanation || "";
    }
    return row;
  });
}


// How each question went across all attempts, for the teacher.
// attempts: [{ perQuestion, answers }]; questions: the current paper.
// Questions removed since the attempts were made are left out.
function questionStats({ questions, attempts }) {
  const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
  return questions.map((q, i) => {
    const marks = Number(q.marks) > 0 ? Number(q.marks) : 1;
    let answered = 0, correct = 0, wrong = 0, unanswered = 0, pending = 0, graded = 0, gradedRatio = 0;
    const optionCounts = new Map();
    let seen = 0;

    for (const a of attempts) {
      const e = (a.perQuestion || []).find((x) => x.questionId === q._id);
      if (!e) continue;
      seen += 1;
      if (!e.answered) { unanswered += 1; continue; }
      answered += 1;
      if (e.auto) {
        if (e.correct) correct += 1; else wrong += 1;
        const given = (a.answers || []).find((x) => x.questionId === q._id);
        const picks = q.type === "msq" ? norm(given && given.answer).split(",").map(norm).filter(Boolean) : [norm(given && given.answer)];
        for (const p of picks) if (p) optionCounts.set(p, (optionCounts.get(p) || 0) + 1);
      } else if (e.awarded === null || e.awarded === undefined) {
        pending += 1;
      } else {
        graded += 1;
        gradedRatio += e.awarded / (e.marks || marks);
      }
    }

    const auto = isAutoType(q.type);
    return {
      questionId: q._id,
      number: i + 1,
      text: q.text,
      type: q.type,
      marks,
      auto,
      attempts: seen,
      answered,
      unanswered,
      // auto-marked questions
      correct: auto ? correct : null,
      wrong: auto ? wrong : null,
      percentCorrect: auto ? pct(correct, seen) : null,
      // written questions
      pending: auto ? null : pending,
      graded: auto ? null : graded,
      averagePercent: auto ? null : graded > 0 ? pct(gradedRatio, graded) : null,
      options: auto && (q.type === "mcq" || q.type === "msq")
        ? (q.options || []).map((o) => ({
            option: o,
            count: optionCounts.get(norm(o)) || 0,
            correct: q.type === "mcq" ? norm(q.correctAnswer) === norm(o) : norm(q.correctAnswer).split(",").map(norm).includes(norm(o)),
          }))
        : [],
    };
  });
}

module.exports = {
  questionStats,
  AUTO_TYPES,
  isAutoType,
  gradeAttempt,
  summarize,
  applyManualMarks,
  applyFeedback,
  buildReview,
  statusOf,
  round2,
};
