/**
 * attemptController.js
 * Everything about taking an assessment online:
 *   - the owner's share link and its locks (schedule, access code, one attempt per email)
 *   - the student's side: info, start, submit (marked on the server, but the
 *     student sees no marks until the teacher finalizes the result)
 *   - the owner's side: results, a student's answers, manual grading, finalizing, CSV
 *   - the public leaderboard
 *
 * Every rule is enforced here on the server; the pages only reflect it.
 */
const { nanoid } = require("nanoid");
const validator = require("validator");
const { Assessments, Questions } = require("../models");
const scoring = require("../services/attemptScoring");
const attemptToken = require("../utils/attemptToken");
const codeLanguages = require("../utils/codeLanguages");
const codeRunner = require("../services/codeRunner");
const draftStore = require("../services/draftStore");
const aiMarker = require("../services/aiMarker");
const emailService = require("../services/emailService");
const { buildMarksheetPDF, marksheetFilename } = require("../services/marksheetService");
const { toCsv, formatDuration } = require("../utils/csv");
const { isFinal } = require("../utils/finalized");
const batchAccess = require("../services/batchAccess");
const { scheduleStatus } = require("../utils/schedule");
const { isAdminOrAbove } = require("../utils/roles");

const MAX_ANSWER_LENGTH = 10000;
const MAX_TEST_RUNS = 40; // "Run my code" presses per attempt
const TEST_RUN_BUDGET_MS = 25000; // one "Run" press (a hosted code runner needs a few seconds to compile)
const CODE_RUN_BUDGET_MS = 45000; // all coding questions of one submission together
const MAX_NAME_LENGTH = 100;
const SESSION_TTL_MS = 48 * 3600 * 1000;

// ---------- helpers ----------

// The questions of a saved paper, in order, leaving out any an admin removed.
function activeQuestions(assessment) {
  return (assessment.questions || [])
    .map((id) => Questions.findById(id))
    .filter((q) => q && !(q.moderation && q.moderation.status === "removed"));
}


function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The owner can open their assessment's results; so can an admin, who looks
// after the whole platform. Sharing settings stay with the owner (see makeShareable).
const ownedAssessment = (req) =>
  Assessments.findOne((a) => a._id === req.params.id && (a.user === req.user._id || isAdminOrAbove(req.user)));
const strictlyOwned = (req) => Assessments.findOne((a) => a._id === req.params.id && a.user === req.user._id);
const sharedAssessment = (slug) => Assessments.findOne((a) => a.shareSlug === slug && a.isShareable);
// Anti-cheating options. Counting tab switches is on unless the owner turns it
// off; shuffling the order of questions is opt-in.
const shuffleQuestionsOf = (assessment) => !!(assessment.security && assessment.security.shuffleQuestions);
const trackTabSwitchesOf = (assessment) => !(assessment.security && assessment.security.trackTabSwitches === false);
const isTrue = (v) => !!v && v !== "false";
const showReviewOf = (assessment) => assessment.showReview !== false;
// Other students' names and scores are private unless the owner opts in.
const showLeaderboardOf = (assessment) => assessment.showLeaderboard === true;
// E-mailing every student their marksheet is opt-in.
const emailMarksheetOf = (assessment) => assessment.emailMarksheet === true;
const MARKSHEET_EMAIL_GAP_MS = 60 * 1000;
const totalMarksOf = (questions) => scoring.round2(questions.reduce((s, q) => s + (Number(q.marks) > 0 ? Number(q.marks) : 1), 0));

function cleanEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (email && !validator.isEmail(email)) return { error: "Please enter a valid email address." };
  return { email };
}

// A logged-in student's account fills in whatever they left blank, so their
// attempts are tied to the account (and to its email for "one per email").
function identityOf(req, rawEmail) {
  const { email, error } = cleanEmail(rawEmail);
  if (error) return { error };
  const user = req.user || null;
  return { email: email || (user ? String(user.email || "").trim().toLowerCase() : ""), user };
}

const alreadyAttempted = (attempts, email, user) =>
  attempts.some(
    (a) => (email && (a.respondentEmail || "").trim().toLowerCase() === email) || (user && a.userId === user._id)
  );

const cleanName = (raw) => String(raw || "").trim().slice(0, MAX_NAME_LENGTH) || "Anonymous";

// Schedule + access code. Returns { status, message } to refuse, or null.
function gateProblem(assessment, code) {
  const status = scheduleStatus(assessment.schedule);
  if (status === "not_started") {
    return { status: 403, message: `This assessment opens at ${new Date(assessment.schedule.startsAt).toLocaleString()}.` };
  }
  if (status === "closed") {
    return { status: 403, message: `This assessment closed at ${new Date(assessment.schedule.endsAt).toLocaleString()}.` };
  }
  const security = assessment.security || {};
  if (security.accessCode && security.accessCode !== String(code || "").trim()) {
    return { status: 403, message: "Incorrect access code." };
  }
  return null;
}

// Attempts saved before marking was snapshotted have no per-question record;
// work one out from the stored answers so old results still open.
function snapshotOf(assessment, attempt, questions) {
  if (Array.isArray(attempt.perQuestion)) return attempt.perQuestion;
  return scoring.gradeAttempt({ questions, answers: attempt.answers || [], negativeMarking: assessment.negativeMarking });
}

function summaryRow(assessment, attempt, questions) {
  const s = scoring.summarize(snapshotOf(assessment, attempt, questions));
  return {
    _id: attempt._id,
    respondentName: attempt.respondentName || "Anonymous",
    respondentEmail: attempt.respondentEmail || "",
    score: s.score,
    totalMarks: s.totalMarks,
    percentage: s.percentage,
    pendingCount: s.pendingCount,
    pendingMarks: s.pendingMarks,
    submittedAt: attempt.submittedAt,
    durationSeconds: Number.isFinite(attempt.durationSeconds) ? attempt.durationSeconds : null,
    gradedAt: attempt.gradedAt || null,
    tabSwitches: Number.isFinite(attempt.tabSwitches) ? attempt.tabSwitches : null,
    awaySeconds: Number.isFinite(attempt.awaySeconds) ? attempt.awaySeconds : null,
    finalized: isFinal(attempt),
    finalizedAt: attempt.finalizedAt || null,
  };
}

// Owner-only (kept out of summaryRow, which students' own screens also use):
// the AI has suggested marks the teacher hasn't looked at yet.
const aiReadyOf = (attempt, pendingCount) =>
  !!(attempt.aiMarking && attempt.aiMarking.suggestions && Object.keys(attempt.aiMarking.suggestions).length > 0 && pendingCount > 0);

// ---------- 1. Sharing (owner) ----------
// The owner can lock a link down any combination of ways:
//  - a schedule window (startsAt / endsAt)
//  - an access code the student must enter before the questions are sent
//  - one attempt per email
// and choose whether students see a review of their answers afterwards.
async function makeShareable(req, res, next) {
  try {
    const assessment = strictlyOwned(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });

    const { oneAttemptPerEmail = false, accessCode = "", startsAt = null, endsAt = null, showReview, showLeaderboard, shuffleQuestions, trackTabSwitches, emailMarksheet } = req.body || {};
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
      return res.status(400).json({ message: "The closing time must be after the opening time." });
    }
    const shareSlug = assessment.shareSlug || nanoid(10);

    const updated = Assessments.update(assessment._id, {
      isShareable: true,
      shareSlug,
      security: {
        oneAttemptPerEmail: !!oneAttemptPerEmail,
        accessCode: String(accessCode || "").trim(),
        shuffleQuestions: shuffleQuestions === undefined ? shuffleQuestionsOf(assessment) : isTrue(shuffleQuestions),
        trackTabSwitches: trackTabSwitches === undefined ? trackTabSwitchesOf(assessment) : isTrue(trackTabSwitches),
      },
      schedule: { startsAt: startsAt || null, endsAt: endsAt || null },
      showReview: showReview === undefined ? showReviewOf(assessment) : !!showReview && showReview !== "false",
      showLeaderboard:
        showLeaderboard === undefined ? showLeaderboardOf(assessment) : !!showLeaderboard && showLeaderboard !== "false",
      emailMarksheet: emailMarksheet === undefined ? emailMarksheetOf(assessment) : isTrue(emailMarksheet),
    });

    res.json({
      shareSlug: updated.shareSlug,
      security: updated.security,
      schedule: updated.schedule,
      showReview: showReviewOf(updated),
      showLeaderboard: showLeaderboardOf(updated),
      emailMarksheet: emailMarksheetOf(updated),
    });
  } catch (err) {
    next(err);
  }
}

// ---------- 2. Student: info, start, submit ----------
// Lightweight and public: just enough for the page to know what to ask for.
async function getShareInfo(req, res, next) {
  try {
    const assessment = sharedAssessment(req.params.slug);
    if (!assessment) return res.status(404).json({ message: "This link is invalid or no longer active." });
    const questions = activeQuestions(assessment);
    const neg = assessment.negativeMarking || {};

    res.json({
      topic: assessment.topic,
      totalQuestions: questions.length,
      totalMarks: totalMarksOf(questions),
      totalDurationMinutes: assessment.totalDurationMinutes || 0,
      negativeMarking: { enabled: !!neg.enabled, value: Number(neg.value) || 0 },
      requiresAccessCode: !!(assessment.security && assessment.security.accessCode),
      oneAttemptPerEmail: !!(assessment.security && assessment.security.oneAttemptPerEmail),
      schedule: assessment.schedule || { startsAt: null, endsAt: null },
      status: scheduleStatus(assessment.schedule),
      leaderboardEnabled: showLeaderboardOf(assessment),
      trackTabSwitches: trackTabSwitchesOf(assessment),
      shuffleQuestions: shuffleQuestionsOf(assessment),
      batchOnly: batchAccess.isBatchOnly(assessment),
    });
  } catch (err) {
    next(err);
  }
}

// Checks the locks, then hands back the questions - with answers stripped and
// each choice question's options shuffled for this student - plus a signed
// token that records WHEN they started, so the time limit is enforced here.
//
// Starting again doesn't buy more time: the clock carries over when the
// student's own token comes back (a page refresh) or, if they gave an email,
// when the same email starts again while its attempt is still running.
async function startAttempt(req, res, next) {
  try {
    const { respondentEmail = "", code = "", resumeToken } = req.body || {};
    const assessment = sharedAssessment(req.params.slug);
    if (!assessment) return res.status(404).json({ message: "This link is invalid or no longer active." });

    const blocked = gateProblem(assessment, code);
    if (blocked) return res.status(blocked.status).json({ message: blocked.message });
    const notYours = batchAccess.accessProblem(assessment, req.user);
    if (notYours) return res.status(notYours.status).json({ message: notYours.message });

    const { email, user, error } = identityOf(req, respondentEmail);
    if (error) return res.status(400).json({ message: error });

    const security = assessment.security || {};
    const attempts = assessment.attempts || [];
    if (batchAccess.limitedToOneAttempt(assessment, user) && alreadyAttempted(attempts, "", user)) {
      return res.status(403).json({ message: "You have already submitted this assessment." });
    }
    if (security.oneAttemptPerEmail) {
      if (!email) return res.status(400).json({ message: "An email is required for this assessment." });
      if (alreadyAttempted(attempts, email, user)) {
        return res.status(403).json({ message: "This email has already submitted an attempt for this assessment." });
      }
    }

    const questions = activeQuestions(assessment);
    if (questions.length === 0) return res.status(409).json({ message: "This assessment has no questions yet." });

    const now = Date.now();
    const submitted = new Set(attempts.map((a) => a._id));
    const live = (s) => !submitted.has(s.sid) && !attemptToken.timing(s, now).expired;
    const storedSessions = assessment.sessions || [];
    const sessions = storedSessions.filter((s) => now - s.startedAt < SESSION_TTL_MS && !submitted.has(s.sid));
    let sessionsChanged = sessions.length !== storedSessions.length; // old ones were dropped

    let session = null;
    const resumed = attemptToken.verify(resumeToken);
    if (resumed && resumed.aid === assessment._id && live(resumed)) session = resumed;
    if (!session && email) {
      const found = sessions.find((s) => s.email === email && live(s));
      if (found) session = found;
    }
    if (!session) {
      session = { sid: nanoid(16), startedAt: now, dur: Number(assessment.totalDurationMinutes) > 0 ? Number(assessment.totalDurationMinutes) : 0 };
      // Only students who gave an email can be recognised if they start again.
      if (email) {
        sessions.push({ ...session, email });
        sessionsChanged = true;
      }
    }
    if (sessionsChanged) Assessments.update(assessment._id, { sessions });

    // The saved draft goes back only to someone who can prove the attempt is
    // theirs: they hold its token (a refresh) or are logged into the account
    // that saved it. Typing the same email is not enough - otherwise a
    // classmate could read someone else's answers.
    let draft = null;
    const saved = draftStore.get(session.sid);
    if (saved && saved.assessmentId === assessment._id && (session === resumed || (user && saved.userId === user._id))) {
      const valid = new Set(questions.map((q) => q._id));
      draft = {
        answers: Object.fromEntries(saved.answers.filter((a) => valid.has(a.questionId)).map((a) => [a.questionId, a.answer])),
        languages: Object.fromEntries(saved.answers.filter((a) => valid.has(a.questionId) && a.language).map((a) => [a.questionId, a.language])),
        tabSwitches: saved.tabSwitches || 0,
        awaySeconds: saved.awaySeconds || 0,
        savedAt: saved.savedAt,
      };
    }

    const token = attemptToken.issue({
      sid: session.sid,
      assessmentId: assessment._id,
      startedAt: session.startedAt,
      durationMinutes: session.dur,
    });
    const t = attemptToken.timing(session, now);
    const neg = assessment.negativeMarking || {};

    res.json({
      attemptToken: token,
      secondsLeft: t.timed ? t.secondsLeft : null,
      draft,
      assessment: {
        _id: assessment._id,
        topic: assessment.topic,
        category: assessment.category,
        totalQuestions: questions.length,
        totalMarks: totalMarksOf(questions),
        totalDurationMinutes: session.dur,
        negativeMarking: { enabled: !!neg.enabled, value: Number(neg.value) || 0 },
        trackTabSwitches: trackTabSwitchesOf(assessment),
        // The languages that can be run right now (the rest are checked after submitting).
        runLanguages: await codeRunner.runnableLanguages(),
        questions: (shuffleQuestionsOf(assessment) ? shuffleArray(questions) : questions).map((q) => ({
          _id: q._id,
          text: q.text,
          type: q.type,
          marks: Number(q.marks) > 0 ? Number(q.marks) : 1,
          section: q.section || "",
          // A coding question with test cases is marked by running the code.
          // Only the tests the teacher left visible are sent; hidden ones never leave the server.
          autoRun: q.type === "coding" && codeRunner.cleanTestCases(q.testCases).length > 0,
          sampleTests:
            q.type === "coding"
              ? codeRunner.cleanTestCases(q.testCases).filter((t) => !t.hidden).map((t) => ({ input: t.input, expectedOutput: t.expectedOutput }))
              : [],
          options: (q.type === "mcq" || q.type === "msq") && Array.isArray(q.options) ? shuffleArray(q.options) : [],
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

// Keeps only answers to real questions of this paper, as plain capped text.
function cleanAnswers(raw, questions) {
  const byId = new Map(questions.map((q) => [q._id, q]));
  const valid = new Set(byId.keys());
  const latest = new Map();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item.questionId !== "string" || !valid.has(item.questionId)) continue;
    if (typeof item.answer !== "string") continue;
    const entry = { answer: item.answer.slice(0, MAX_ANSWER_LENGTH) };
    // Only coding answers carry a language (from the editor's language list).
    const q = byId.get(item.questionId);
    const language = q && q.type === "coding" ? codeLanguages.cleanLanguage(item.language) : "";
    if (language) entry.language = language;
    latest.set(item.questionId, entry);
  }
  return [...latest.entries()].map(([questionId, e]) => ({ questionId, answer: e.answer, ...(e.language ? { language: e.language } : {}) }));
}

// Whole numbers only, capped, so a tampered value can't be absurd.
function cleanCount(raw, max) {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
}

// Runs each answered coding question that has test cases. A question that
// couldn't be run gets no entry, so it is left for a teacher to grade.
async function runCodeQuestions(questions, given) {
  const answerOf = new Map(given.map((a) => [a.questionId, a.answer]));
  const languageOf = new Map(given.map((a) => [a.questionId, a.language]));
  const deadline = Date.now() + CODE_RUN_BUDGET_MS;
  const results = {};
  for (const q of questions) {
    if (q.type !== "coding") continue;
    const code = answerOf.get(q._id);
    if (!code || !code.trim()) continue;
    // A language that can't be run here (no Judge0 set up) gets no entry, so AI and the teacher mark it.
    const r = await codeRunner.runTests(code, q.testCases, { deadline, language: languageOf.get(q._id) });
    if (!r.error) results[q._id] = r;
  }
  return results;
}

async function submitAttempt(req, res, next) {
  try {
    const { respondentName, respondentEmail = "", code = "", answers, attemptToken: tokenText, tabSwitches, awaySeconds } = req.body || {};
    const assessment = sharedAssessment(req.params.slug);
    if (!assessment) return res.status(404).json({ message: "This link is invalid or no longer active." });

    // Everything is re-checked at submit time, so sitting on the questions
    // past the close time, or past the time limit, doesn't work.
    const blocked = gateProblem(assessment, code);
    if (blocked) return res.status(blocked.status).json({ message: blocked.message });
    const notYours = batchAccess.accessProblem(assessment, req.user);
    if (notYours) return res.status(notYours.status).json({ message: notYours.message });

    const { email, user, error } = identityOf(req, respondentEmail);
    if (error) return res.status(400).json({ message: error });
    if (batchAccess.limitedToOneAttempt(assessment, user) && alreadyAttempted(assessment.attempts || [], "", user)) {
      return res.status(403).json({ message: "You have already submitted this assessment." });
    }

    const now = Date.now();
    const payload = attemptToken.verify(tokenText);
    if (!payload || payload.aid !== assessment._id) {
      return res.status(400).json({ message: "This attempt is no longer valid. Please open the link and start again." });
    }
    const attempts = assessment.attempts || [];
    if (attempts.some((a) => a._id === payload.sid)) {
      return res.status(409).json({ message: "This attempt was already submitted." });
    }
    const timing = attemptToken.timing(payload, now);
    if (timing.tooLate) {
      return res.status(403).json({ message: "Time is up - this attempt can no longer be submitted." });
    }

    const security = assessment.security || {};
    if (security.oneAttemptPerEmail) {
      if (!email) return res.status(400).json({ message: "An email is required for this assessment." });
      if (alreadyAttempted(attempts, email, user)) {
        return res.status(403).json({ message: "This email has already submitted an attempt for this assessment." });
      }
    }

    const questions = activeQuestions(assessment);
    const given = cleanAnswers(answers, questions);
    const codeResults = await runCodeQuestions(questions, given);

    // Running code takes time, so the attempts list is read again afterwards:
    // a second submit of the same attempt, or the same email, can't slip in meanwhile.
    const current = Assessments.findById(assessment._id) || assessment;
    const attemptsNow = current.attempts || [];
    if (attemptsNow.some((a) => a._id === payload.sid)) {
      return res.status(409).json({ message: "This attempt was already submitted." });
    }
    if (security.oneAttemptPerEmail && alreadyAttempted(attemptsNow, email, user)) {
      return res.status(403).json({ message: "This email has already submitted an attempt for this assessment." });
    }

    const perQuestion = scoring.gradeAttempt({ questions, answers: given, negativeMarking: assessment.negativeMarking, codeResults });
    const summary = scoring.summarize(perQuestion);

    const elapsed = Math.max(0, Math.round((now - payload.startedAt) / 1000));
    const attempt = {
      _id: payload.sid,
      respondentName: cleanName(respondentName || (user && user.name)),
      respondentEmail: email,
      userId: user ? user._id : null,
      answers: given,
      perQuestion,
      score: summary.score,
      totalMarks: summary.totalMarks,
      pendingCount: summary.pendingCount,
      startedAt: new Date(payload.startedAt).toISOString(),
      submittedAt: new Date(now).toISOString(),
      durationSeconds: timing.timed ? Math.min(elapsed, payload.dur * 60) : elapsed,
      gradedAt: null,
      // Hidden from the student until the teacher finalizes it.
      finalizedAt: null,
      tabSwitches: trackTabSwitchesOf(assessment) ? cleanCount(tabSwitches, 999) : null,
      awaySeconds: trackTabSwitchesOf(assessment) ? cleanCount(awaySeconds, 86400) : null,
    };

    // No await between reading the attempts and writing them back, so two
    // submissions can't overwrite each other.
    Assessments.update(assessment._id, {
      attempts: [...attemptsNow, attempt],
      sessions: (current.sessions || []).filter((s) => s.sid !== payload.sid),
    });

    draftStore.remove(payload.sid);

    // Written answers get an AI suggestion for the teacher, in the background.
    // The student never waits for it and never sees it.
    if (summary.pendingCount > 0) aiMarker.queueAttempt(assessment._id, attempt._id);

    // No marks, no review: the student only learns that the paper arrived.
    // The receipt code lets them look the result up once the teacher has finalized it.
    res.json({
      submitted: true,
      resultsPending: true,
      receipt: `${assessment.shareSlug}.${attempt._id}`,
      submittedAt: attempt.submittedAt,
      message: "Your answers have been submitted. Your teacher will review them and publish your result.",
    });
  } catch (err) {
    next(err);
  }
}

// ---------- Auto-save and "Run my code" ----------
// Both need the signed attempt token, so only a student who has really started
// this attempt (and hasn't finished it) can use them.
function liveAttempt(req, res) {
  const assessment = sharedAssessment(req.params.slug);
  if (!assessment) {
    res.status(404).json({ message: "This link is invalid or no longer active." });
    return null;
  }
  const notYours = batchAccess.accessProblem(assessment, req.user);
  if (notYours) {
    res.status(notYours.status).json({ message: notYours.message });
    return null;
  }
  const payload = attemptToken.verify((req.body || {}).attemptToken);
  if (!payload || payload.aid !== assessment._id) {
    res.status(400).json({ message: "This attempt is no longer valid. Please open the link and start again." });
    return null;
  }
  if ((assessment.attempts || []).some((a) => a._id === payload.sid)) {
    res.status(409).json({ message: "This attempt was already submitted." });
    return null;
  }
  if (attemptToken.timing(payload).tooLate) {
    res.status(403).json({ message: "Time is up - this attempt can no longer be changed." });
    return null;
  }
  return { assessment, payload };
}

// PUT body: { attemptToken, answers: [{questionId, answer}], tabSwitches, awaySeconds }
async function saveDraft(req, res, next) {
  try {
    const live = liveAttempt(req, res);
    if (!live) return;
    const { assessment, payload } = live;
    const body = req.body || {};
    const prev = draftStore.get(payload.sid);

    const result = draftStore.save({
      sid: payload.sid,
      assessmentId: assessment._id,
      userId: (req.user && req.user._id) || (prev && prev.userId) || null,
      startedAt: payload.startedAt,
      dur: payload.dur,
      answers: cleanAnswers(body.answers, activeQuestions(assessment)),
      tabSwitches: cleanCount(body.tabSwitches, 999),
      awaySeconds: cleanCount(body.awaySeconds, 86400),
    });
    if (!result.ok) return res.status(429).json({ message: "Saving too quickly." });
    res.json({ savedAt: result.savedAt });
  } catch (err) {
    next(err);
  }
}

const testRuns = new Map(); // sid -> { count, last }
const testRunning = new Set(); // sids with a run in progress
setInterval(() => {
  const cutoff = Date.now() - 3 * 3600 * 1000;
  for (const [sid, r] of testRuns) if (r.last < cutoff) testRuns.delete(sid);
}, 10 * 60 * 1000).unref();

// POST body: { attemptToken, questionId, code }
// Runs the student's code on the examples the teacher left visible - never the
// hidden tests - and reports each one. Nothing is marked or saved.
async function runCode(req, res, next) {
  try {
    const live = liveAttempt(req, res);
    if (!live) return;
    const { assessment, payload } = live;
    const { questionId, code, language, custom, stdin } = req.body || {};

    if (typeof code !== "string" || code.trim() === "") return res.status(400).json({ message: "Write some code first." });
    if (code.length > MAX_ANSWER_LENGTH) return res.status(400).json({ message: "That code is too long to run." });
    const lang = codeLanguages.languageOrDefault(language);
    if (!(await codeRunner.canRun(lang))) {
      return res.status(400).json({ message: `${codeLanguages.labelOf(lang)} can't be run on this server. You can still submit; your answer is checked afterwards.` });
    }
    const question = activeQuestions(assessment).find((q) => q._id === questionId);
    if (!question || question.type !== "coding") return res.status(400).json({ message: "That isn't a coding question." });
    const isCustom = custom === true;
    let visible = [];
    if (!isCustom) {
      visible = codeRunner.cleanTestCases(question.testCases).filter((t) => !t.hidden);
      if (visible.length === 0) return res.status(400).json({ message: "This question has no example tests to run." });
    }

    if (testRunning.has(payload.sid)) return res.status(429).json({ message: "Your code is already running. Wait for it to finish." });
    const used = testRuns.get(payload.sid) || { count: 0, last: 0 };
    if (used.count >= MAX_TEST_RUNS) {
      return res.status(429).json({ message: `You've used all ${MAX_TEST_RUNS} test runs for this attempt. You can still submit.` });
    }
    testRuns.set(payload.sid, { count: used.count + 1, last: Date.now() });

    testRunning.add(payload.sid);
    const deadline = Date.now() + TEST_RUN_BUDGET_MS;
    const unavailable = { message: "Running code isn't available right now. You can still submit; your answer will be checked afterwards." };
    let out;
    try {
      out = isCustom
        ? await codeRunner.runCustom(code, typeof stdin === "string" ? stdin : "", { deadline, language: lang })
        : await codeRunner.runExamples(code, visible, { deadline, language: lang });
    } finally {
      testRunning.delete(payload.sid);
    }
    if (out.error) return res.status(503).json(unavailable);
    const runsLeft = MAX_TEST_RUNS - (used.count + 1);
    if (isCustom) {
      return res.json({ custom: true, ok: out.ok, stdout: out.stdout, reason: out.reason, message: out.message, runsLeft });
    }
    res.json({
      results: out.results,
      passed: out.results.filter((r) => r.passed).length,
      total: out.results.length,
      runsLeft,
    });
  } catch (err) {
    next(err);
  }
}

// ---------- 3. Public leaderboard ----------
async function getLeaderboard(req, res, next) {
  try {
    const assessment = sharedAssessment(req.params.slug);
    if (!assessment) return res.status(404).json({ message: "This link is invalid or no longer active." });
    if (!showLeaderboardOf(assessment)) {
      return res.status(403).json({ message: "The leaderboard is not public for this assessment." });
    }

    const questions = activeQuestions(assessment);
    // Only results the teacher has finalized are ranked.
    const rows = (assessment.attempts || []).filter(isFinal).map((a) => summaryRow(assessment, a, questions));
    // Highest score first; a tie goes to whoever finished faster, then earlier.
    rows.sort(
      (a, b) =>
        b.score - a.score ||
        (a.durationSeconds ?? Infinity) - (b.durationSeconds ?? Infinity) ||
        new Date(a.submittedAt) - new Date(b.submittedAt)
    );

    res.json({
      topic: assessment.topic,
      totalMarks: totalMarksOf(questions),
      leaderboard: rows.slice(0, 10).map((r) => ({
        respondentName: r.respondentName,
        score: r.score,
        totalMarks: r.totalMarks,
        percentage: r.percentage,
        provisional: r.pendingCount > 0, // written answers still being graded
        submittedAt: r.submittedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
}

// ---------- 4. Owner: results ----------
function buildStats(rows, totalMarks) {
  if (rows.length === 0) {
    return { count: 0, average: 0, averagePercentage: 0, highest: 0, lowest: 0, awaitingReview: 0, awaitingFinalization: 0, totalMarks };
  }
  const scores = rows.map((r) => r.score);
  const average = scores.reduce((a, b) => a + b, 0) / scores.length;
  return {
    count: rows.length,
    average: scoring.round2(average),
    averagePercentage: totalMarks > 0 ? Math.round((average / totalMarks) * 1000) / 10 : 0,
    highest: Math.max(...scores),
    lowest: Math.min(...scores),
    awaitingReview: rows.filter((r) => r.pendingCount > 0).length,
    awaitingFinalization: rows.filter((r) => !r.finalized).length,
    totalMarks,
  };
}

// Which questions students struggled with. Auto-marked questions get the
// share who got them right and how often each option was picked; written
// questions get the average of the grades given so far.
async function getQuestionAnalytics(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const questions = activeQuestions(assessment);
    const attempts = (assessment.attempts || []).map((a) => ({ perQuestion: snapshotOf(assessment, a, questions), answers: a.answers || [] }));
    const stats = scoring.questionStats({ questions, attempts });
    const hardest = stats
      .filter((q) => q.auto && q.attempts > 0)
      .sort((a, b) => a.percentCorrect - b.percentCorrect || a.number - b.number)
      .slice(0, 3)
      .map((q) => q.questionId);
    res.json({ attempts: attempts.length, questions: stats, hardest });
  } catch (err) {
    next(err);
  }
}

async function listAttempts(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });

    const questions = activeQuestions(assessment);
    const rows = (assessment.attempts || [])
      .map((a) => {
        const row = summaryRow(assessment, a, questions);
        return { ...row, aiReady: aiReadyOf(a, row.pendingCount), aiStatus: aiInfo(a).status };
      })
      .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
    const totalMarks = totalMarksOf(questions);

    res.json({
      assessment: {
        _id: assessment._id,
        topic: assessment.topic,
        isShareable: !!assessment.isShareable,
        shareSlug: assessment.shareSlug || null,
        totalQuestions: questions.length,
        totalMarks,
        negativeMarking: assessment.negativeMarking || { enabled: false, value: 0 },
      },
      stats: buildStats(rows, totalMarks),
      aiEnabled: aiMarker.isEnabled(),
      attempts: rows,
    });
  } catch (err) {
    next(err);
  }
}

// What the teacher is told about the AI's marking of one attempt. A run that
// has been "running" for minutes (the server restarted meanwhile) counts as failed.
const AI_STALE_RUNNING_MS = 5 * 60 * 1000;
const AI_STALE_QUEUED_MS = 30 * 60 * 1000; // a big class can wait a while in the queue
function aiInfo(attempt) {
  const m = attempt.aiMarking;
  const enabled = aiMarker.isEnabled();
  if (!m) return { enabled, status: "none", error: "" };
  const stale =
    (m.status === "running" && Date.now() - new Date(m.startedAt || 0).getTime() > AI_STALE_RUNNING_MS) ||
    (m.status === "queued" && Date.now() - new Date(m.queuedAt || 0).getTime() > AI_STALE_QUEUED_MS);
  return { enabled, status: stale ? "failed" : m.status, at: m.at || null, error: stale ? "The AI marking stopped. Press 'Ask the AI to mark' to try again." : m.error || "" };
}

function attemptDetail(assessment, attempt, questions) {
  const perQuestion = snapshotOf(assessment, attempt, questions);
  const suggestions = (attempt.aiMarking && attempt.aiMarking.suggestions) || {};
  return {
    attempt: { ...summaryRow(assessment, attempt, questions), remark: attempt.remark || "" },
    ai: aiInfo(attempt),
    questions: scoring
      .buildReview({ perQuestion, questions, answers: attempt.answers || [], includeAnswers: true })
      // A suggestion is shown only while the question still waits for the teacher.
      .map((row) => (row.status === "pending" && suggestions[row.questionId] ? { ...row, aiSuggestion: suggestions[row.questionId] } : row)),
  };
}

async function getAttempt(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempt = (assessment.attempts || []).find((a) => a._id === req.params.attemptId);
    if (!attempt) return res.status(404).json({ message: "Attempt not found." });
    res.json(attemptDetail(assessment, attempt, activeQuestions(assessment)));
  } catch (err) {
    next(err);
  }
}

// PATCH body: { marks: { [questionId]: number | null } } - written questions are
// graded here, and the automatic mark of an MCQ can be overruled; null takes a
// grade back (an overruled MCQ returns to its automatic mark).
async function gradeAttemptManually(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempts = assessment.attempts || [];
    const attempt = attempts.find((a) => a._id === req.params.attemptId);
    if (!attempt) return res.status(404).json({ message: "Attempt not found." });

    const questions = activeQuestions(assessment);
    const body = req.body || {};
    let result = scoring.applyManualMarks(snapshotOf(assessment, attempt, questions), body.marks === undefined ? {} : body.marks);
    if (result.error) return res.status(400).json({ message: result.error });
    result = scoring.applyFeedback(result.perQuestion, body.feedback);
    if (result.error) return res.status(400).json({ message: result.error });

    const summary = scoring.summarize(result.perQuestion);
    const updatedAttempt = {
      ...attempt,
      perQuestion: result.perQuestion,
      score: summary.score,
      totalMarks: summary.totalMarks,
      pendingCount: summary.pendingCount,
      gradedAt: new Date().toISOString(),
      gradedBy: req.user._id,
    };
    if (body.remark !== undefined) {
      const remark = String(body.remark === null ? "" : body.remark).trim().slice(0, 2000);
      if (remark) updatedAttempt.remark = remark;
      else delete updatedAttempt.remark;
    }
    Assessments.update(assessment._id, { attempts: attempts.map((a) => (a._id === attempt._id ? updatedAttempt : a)) });

    res.json(attemptDetail(assessment, updatedAttempt, questions));
  } catch (err) {
    next(err);
  }
}

// Removing an attempt also lets that email try again when it's one per email.
async function deleteAttempt(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempts = assessment.attempts || [];
    if (!attempts.some((a) => a._id === req.params.attemptId)) {
      return res.status(404).json({ message: "Attempt not found." });
    }
    Assessments.update(assessment._id, { attempts: attempts.filter((a) => a._id !== req.params.attemptId) });
    res.json({ message: "Attempt deleted." });
  } catch (err) {
    next(err);
  }
}

async function exportAttemptsCsv(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });

    const questions = activeQuestions(assessment);
    const attempts = [...(assessment.attempts || [])].sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt));

    const header = [
      "Name",
      "Email",
      "Score",
      "Out of",
      "Percent",
      "Status",
      "Submitted at",
      "Time taken (m:ss)",
      "Tab switches",
      ...questions.map((q, i) => `Q${i + 1} (${Number(q.marks) > 0 ? Number(q.marks) : 1})`),
    ];
    const rows = attempts.map((a) => {
      const per = snapshotOf(assessment, a, questions);
      const s = scoring.summarize(per);
      const byId = new Map(per.map((e) => [e.questionId, e]));
      return [
        a.respondentName || "Anonymous",
        a.respondentEmail || "",
        s.score,
        s.totalMarks,
        s.percentage,
        s.pendingCount > 0 ? `Awaiting review (${s.pendingCount})` : isFinal(a) ? "Final" : "Not finalized",
        a.submittedAt,
        Number.isFinite(a.durationSeconds) ? formatDuration(a.durationSeconds) : "",
        Number.isFinite(a.tabSwitches) ? a.tabSwitches : "",
        // blank = still waiting for a teacher
        ...questions.map((q) => {
          const e = byId.get(q._id);
          return e && e.awarded !== null ? e.awarded : "";
        }),
      ];
    });

    const safeName = (assessment.topic || "assessment").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "assessment";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-results.csv"`);
    res.send(toCsv([header, ...rows]));
  } catch (err) {
    next(err);
  }
}

// ---------- 5. Student: my own attempts ----------
// Only the student's own marks - never anyone else's.
function myAttemptRows(user) {
  const rows = [];
  for (const assessment of Assessments.find(() => true)) {
    const mine = (assessment.attempts || []).filter((a) => a.userId === user._id);
    if (mine.length === 0) continue;
    const questions = activeQuestions(assessment);
    for (const attempt of mine) {
      const r = summaryRow(assessment, attempt, questions);
      if (!r.finalized) {
        // The teacher hasn't published this result: no marks, no review, no marksheet.
        rows.push({
          _id: attempt._id,
          assessmentId: assessment._id,
          topic: assessment.topic,
          resultsPending: true,
          submittedAt: r.submittedAt,
          durationSeconds: r.durationSeconds,
          reviewAvailable: false,
        });
        continue;
      }
      rows.push({
        _id: attempt._id,
        assessmentId: assessment._id,
        topic: assessment.topic,
        resultsPending: false,
        score: r.score,
        totalMarks: r.totalMarks,
        percentage: r.percentage,
        pendingCount: r.pendingCount,
        submittedAt: r.submittedAt,
        durationSeconds: r.durationSeconds,
        reviewAvailable: showReviewOf(assessment),
      });
    }
  }
  return rows.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
}

async function listMyAttempts(req, res, next) {
  try {
    res.json({ attempts: myAttemptRows(req.user) });
  } catch (err) {
    next(err);
  }
}

async function getMyAttempt(req, res, next) {
  try {
    for (const assessment of Assessments.find(() => true)) {
      const attempt = (assessment.attempts || []).find((a) => a._id === req.params.attemptId && a.userId === req.user._id);
      if (!attempt) continue;
      const questions = activeQuestions(assessment);
      if (!isFinal(attempt)) {
        return res.json({
          attempt: { _id: attempt._id, topic: assessment.topic, submittedAt: attempt.submittedAt, resultsPending: true },
          reviewEnabled: false,
          review: null,
        });
      }
      const r = summaryRow(assessment, attempt, questions);
      const enabled = showReviewOf(assessment);
      return res.json({
        attempt: { ...r, topic: assessment.topic, respondentEmail: undefined },
        reviewEnabled: enabled,
        review: enabled
          ? scoring.buildReview({ perQuestion: snapshotOf(assessment, attempt, questions), questions, answers: attempt.answers || [], includeAnswers: true })
          : null,
      });
    }
    res.status(404).json({ message: "Attempt not found." });
  } catch (err) {
    next(err);
  }
}


// ---------- Marksheet PDF and e-mail ----------
// The PDF holds marks only (no question text, no correct answers). The
// question-wise table is left out when the owner has switched the review off.
async function marksheetPdf(assessment, attempt, questions, { detail }) {
  const perQuestion = snapshotOf(assessment, attempt, questions);
  const summary = scoring.summarize(perQuestion);
  return buildMarksheetPDF({ assessment, attempt, summary, perQuestion, detail });
}

function sendPdf(res, buffer, attempt) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${marksheetFilename(attempt)}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(buffer);
}

// Mails the marksheet to the address the student gave. Returns the mail result,
// or { skipped } when there is nobody to send to or one went out a moment ago.
async function sendMarksheet(assessment, attempt, questions, { detail = showReviewOf(assessment), force = false } = {}) {
  if (!attempt.respondentEmail || !validator.isEmail(attempt.respondentEmail)) return { skipped: "no-email" };
  const last = attempt.marksheetEmailedAt ? new Date(attempt.marksheetEmailedAt).getTime() : 0;
  if (!force && Date.now() - last < MARKSHEET_EMAIL_GAP_MS) return { skipped: "too-soon" };

  const fresh = Assessments.findById(assessment._id) || assessment;
  const stored = (fresh.attempts || []).find((a) => a._id === attempt._id) || attempt;
  const summary = scoring.summarize(snapshotOf(fresh, stored, questions));
  const pdf = await marksheetPdf(fresh, stored, questions, { detail });
  const result = await emailService.sendMarksheetEmail({
    to: stored.respondentEmail,
    name: stored.respondentName,
    topic: fresh.topic,
    score: summary.score,
    totalMarks: summary.totalMarks,
    percentage: summary.percentage,
    pending: summary.pendingCount > 0,
    pdf,
    filename: marksheetFilename(stored),
  });
  Assessments.update(fresh._id, {
    attempts: (Assessments.findById(fresh._id).attempts || []).map((a) =>
      a._id === stored._id ? { ...a, marksheetEmailedAt: new Date().toISOString() } : a
    ),
  });
  return result;
}

// Owner (or admin): download one student's marksheet - always with the table.
async function ownerMarksheet(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempt = (assessment.attempts || []).find((a) => a._id === req.params.attemptId);
    if (!attempt) return res.status(404).json({ message: "Attempt not found." });
    sendPdf(res, await marksheetPdf(assessment, attempt, activeQuestions(assessment), { detail: true }), attempt);
  } catch (err) {
    next(err);
  }
}

// Owner (or admin): e-mail the marksheet to the student.
async function ownerEmailMarksheet(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempt = (assessment.attempts || []).find((a) => a._id === req.params.attemptId);
    if (!attempt) return res.status(404).json({ message: "Attempt not found." });
    if (!isFinal(attempt)) {
      return res.status(409).json({ message: "Finalize this result before sending the marksheet to the student." });
    }
    const out = await sendMarksheet(assessment, attempt, activeQuestions(assessment), { detail: true });
    return respondMail(res, out, attempt);
  } catch (err) {
    next(err);
  }
}

function respondMail(res, out, attempt) {
  if (out.skipped === "no-email") return res.status(400).json({ message: "This student did not give an email address." });
  if (out.skipped === "too-soon") return res.status(429).json({ message: "A marksheet was sent a moment ago. Try again in a minute." });
  res.json({
    sent: !!out.delivered,
    mode: out.mode,
    to: attempt.respondentEmail,
    message: out.delivered ? `Marksheet sent to ${attempt.respondentEmail}.` : "Email is not set up on the server, so nothing was delivered. The marksheet was written to the server log instead.",
  });
}

// Logged-in student: their own marksheet.
async function myMarksheet(req, res, next) {
  try {
    for (const assessment of Assessments.find(() => true)) {
      const attempt = (assessment.attempts || []).find((a) => a._id === req.params.attemptId && a.userId === req.user._id);
      if (!attempt) continue;
      if (!isFinal(attempt)) return res.status(403).json({ message: "Your teacher hasn't published this result yet." });
      return sendPdf(res, await marksheetPdf(assessment, attempt, activeQuestions(assessment), { detail: showReviewOf(assessment) }), attempt);
    }
    res.status(404).json({ message: "Attempt not found." });
  } catch (err) {
    next(err);
  }
}

// Student without an account: the token from the submit response is the key.
function attemptFromMarksheetToken(req) {
  const pass = attemptToken.verifyMarksheet(req.query.token || (req.body && req.body.token));
  if (!pass) return null;
  const assessment = sharedAssessment(req.params.slug);
  if (!assessment || assessment._id !== pass.aid) return null;
  const attempt = (assessment.attempts || []).find((a) => a._id === pass.sid);
  return attempt && isFinal(attempt) ? { assessment, attempt } : null;
}

async function sharedMarksheet(req, res, next) {
  try {
    const found = attemptFromMarksheetToken(req);
    if (!found) return res.status(403).json({ message: "This download link has expired. Ask your teacher for a copy." });
    const { assessment, attempt } = found;
    sendPdf(res, await marksheetPdf(assessment, attempt, activeQuestions(assessment), { detail: showReviewOf(assessment) }), attempt);
  } catch (err) {
    next(err);
  }
}

async function sharedEmailMarksheet(req, res, next) {
  try {
    const found = attemptFromMarksheetToken(req);
    if (!found) return res.status(403).json({ message: "This link has expired. Ask your teacher for a copy." });
    const out = await sendMarksheet(found.assessment, found.attempt, activeQuestions(found.assessment));
    return respondMail(res, out, found.attempt);
  } catch (err) {
    next(err);
  }
}

// Counts for the admin overview: how many students attempted, the average
// percentage, and how many attempts still wait for a teacher.
function attemptOverview(assessment) {
  const attempts = assessment.attempts || [];
  if (attempts.length === 0) return { attemptCount: 0, averagePercentage: 0, pendingReviewCount: 0, toFinalizeCount: 0 };
  const questions = activeQuestions(assessment);
  const rows = attempts.map((a) => summaryRow(assessment, a, questions));
  const avg = rows.reduce((sum, r) => sum + r.percentage, 0) / rows.length;
  return {
    attemptCount: rows.length,
    averagePercentage: Math.round(avg * 10) / 10,
    pendingReviewCount: rows.filter((r) => r.pendingCount > 0).length,
    toFinalizeCount: rows.filter((r) => !r.finalized).length,
  };
}

// ---------- Finalizing results (owner) ----------
// A result stays hidden from the student until the teacher finalizes it. A
// paper with written answers still waiting for marks can't be finalized.
function finalizeOne(assessment, attempt, questions, who) {
  const summary = scoring.summarize(snapshotOf(assessment, attempt, questions));
  if (summary.pendingCount > 0) return { error: summary.pendingCount };
  return {
    attempt: { ...attempt, perQuestion: snapshotOf(assessment, attempt, questions), finalizedAt: new Date().toISOString(), finalizedBy: who },
  };
}

function mailAfterFinalizing(assessment, attempt, questions) {
  if (!emailMarksheetOf(assessment) || !attempt.respondentEmail) return;
  // After the response has gone out; a mail problem must never fail finalizing.
  setImmediate(() => {
    sendMarksheet(assessment, attempt, questions).catch(() => {});
  });
}

async function finalizeAttempt(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempts = assessment.attempts || [];
    const attempt = attempts.find((a) => a._id === req.params.attemptId);
    if (!attempt) return res.status(404).json({ message: "Attempt not found." });

    const questions = activeQuestions(assessment);
    if (isFinal(attempt)) return res.json(attemptDetail(assessment, attempt, questions));

    const done = finalizeOne(assessment, attempt, questions, req.user._id);
    if (done.error) {
      return res.status(409).json({
        message: `Grade the ${done.error} written answer${done.error === 1 ? "" : "s"} first, then finalize.`,
      });
    }
    Assessments.update(assessment._id, { attempts: attempts.map((a) => (a._id === attempt._id ? done.attempt : a)) });
    mailAfterFinalizing(assessment, done.attempt, questions);
    res.json(attemptDetail(assessment, done.attempt, questions));
  } catch (err) {
    next(err);
  }
}

// Takes a published result back, e.g. after spotting a mistake. The student
// stops seeing it straight away.
async function unfinalizeAttempt(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempts = assessment.attempts || [];
    const attempt = attempts.find((a) => a._id === req.params.attemptId);
    if (!attempt) return res.status(404).json({ message: "Attempt not found." });

    const updated = { ...attempt, finalizedAt: null };
    delete updated.finalizedBy;
    Assessments.update(assessment._id, { attempts: attempts.map((a) => (a._id === attempt._id ? updated : a)) });
    res.json(attemptDetail(assessment, updated, activeQuestions(assessment)));
  } catch (err) {
    next(err);
  }
}

// Finalizes every attempt that is fully marked; the ones still waiting for a
// written grade are left alone and counted.
// POST: asks the AI to suggest marks for the written answers of one attempt.
// Returns at once (202); the suggestions appear on the attempt a little later.
async function aiMarkAttempt(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const attempt = (assessment.attempts || []).find((a) => a._id === req.params.attemptId);
    if (!attempt) return res.status(404).json({ message: "Attempt not found." });
    if (!aiMarker.isEnabled()) return res.status(503).json({ message: "AI marking isn't available on this server (no AI key is set up)." });
    if (!aiMarker.attemptsNeedingMarks({ attempts: [attempt] }).length) {
      return res.status(400).json({ message: "There are no written answers waiting for marks on this attempt." });
    }
    const out = aiMarker.queueAttempt(assessment._id, attempt._id);
    res.status(202).json({ status: out === "already" ? "running" : "queued" });
  } catch (err) {
    next(err);
  }
}

// POST: the same for every attempt of this assessment that still has unmarked written answers.
async function aiMarkAll(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    if (!aiMarker.isEnabled()) return res.status(503).json({ message: "AI marking isn't available on this server (no AI key is set up)." });
    const todo = aiMarker.attemptsNeedingMarks(assessment).filter((a) => !isFinal(a));
    let queued = 0;
    for (const a of todo) if (aiMarker.queueAttempt(assessment._id, a._id) === "queued") queued += 1;
    res.status(202).json({ queued, waiting: todo.length });
  } catch (err) {
    next(err);
  }
}

async function finalizeAll(req, res, next) {
  try {
    const assessment = ownedAssessment(req);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    const questions = activeQuestions(assessment);
    let finalized = 0;
    let needGrading = 0;
    const published = [];
    const attempts = (assessment.attempts || []).map((a) => {
      if (isFinal(a)) return a;
      const done = finalizeOne(assessment, a, questions, req.user._id);
      if (done.error) {
        needGrading += 1;
        return a;
      }
      finalized += 1;
      published.push(done.attempt);
      return done.attempt;
    });
    if (finalized > 0) {
      Assessments.update(assessment._id, { attempts });
      published.forEach((a) => mailAfterFinalizing(assessment, a, questions));
    }
    res.json({ finalized, needGrading });
  } catch (err) {
    next(err);
  }
}

// ---------- Student: look up a finalized result ----------
// The receipt code from the submit screen is the key (unguessable). Until the
// teacher finalizes the paper there is nothing to show but its status.
async function getSharedResult(req, res, next) {
  try {
    const assessment = sharedAssessment(req.params.slug);
    if (!assessment) return res.status(404).json({ message: "This link is invalid or no longer active." });
    const attempt = (assessment.attempts || []).find((a) => a._id === req.params.receiptId);
    if (!attempt) return res.status(404).json({ message: "No submission found for that receipt code." });

    if (!isFinal(attempt)) {
      return res.json({
        status: "pending",
        topic: assessment.topic,
        submittedAt: attempt.submittedAt,
        message: "Your teacher hasn't published this result yet. Please check again later.",
      });
    }

    const questions = activeQuestions(assessment);
    const perQuestion = snapshotOf(assessment, attempt, questions);
    const summary = scoring.summarize(perQuestion);
    const reviewEnabled = showReviewOf(assessment);
    res.json({
      status: "final",
      topic: assessment.topic,
      submittedAt: attempt.submittedAt,
      score: summary.score,
      totalMarks: summary.totalMarks,
      percentage: summary.percentage,
      pendingCount: 0,
      pendingMarks: 0,
      remark: attempt.remark || "",
      negativeMarking: assessment.negativeMarking || { enabled: false, value: 0 },
      reviewEnabled,
      leaderboardEnabled: showLeaderboardOf(assessment),
      marksheetToken: attemptToken.issueMarksheet({ sid: attempt._id, assessmentId: assessment._id }),
      review: reviewEnabled
        ? scoring.buildReview({ perQuestion, questions, answers: attempt.answers || [], includeAnswers: true })
        : null,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  summaryRow,
  activeQuestions,
  saveDraft,
  runCode,
  aiMarkAttempt,
  aiMarkAll,
  attemptOverview,
  getQuestionAnalytics,
  listMyAttempts,
  getMyAttempt,
  makeShareable,
  finalizeAttempt,
  unfinalizeAttempt,
  finalizeAll,
  getSharedResult,
  getShareInfo,
  startAttempt,
  submitAttempt,
  getLeaderboard,
  listAttempts,
  getAttempt,
  gradeAttemptManually,
  deleteAttempt,
  exportAttemptsCsv,
  ownerMarksheet,
  ownerEmailMarksheet,
  myMarksheet,
  sharedMarksheet,
  sharedEmailMarksheet,
};
