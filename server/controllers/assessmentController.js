const { cleanTestCases } = require("../services/codeRunner");
const { Assessments, Questions } = require("../models");
const aiService = require("../services/aiService");
const { buildAssessmentPDF } = require("../services/pdfService");
const { buildAssessmentDOCX } = require("../services/docxService");
const assessmentFiles = require("../services/assessmentFiles");
const storage = require("../services/storageService");
const { cleanBranding, stripLogo } = require("../utils/branding");
const settingsService = require("../services/settingsService");
const { isValidGenerationRequest } = require("../utils/validators");
const { isFinal } = require("../utils/finalized");
const {
  TYPE_LABELS,
  QUESTION_TYPES,
  DIFFICULTIES,
  QUESTION_DIFFICULTIES,
  effectiveLevel,
} = require("../utils/sectionTypes");

const GUEST_CAP = Number(process.env.GUEST_FREE_GENERATIONS || 3);
const guestUsageByIp = new Map(); // simple in-memory guest cap, resets on server restart

function sectionLabelFor(type, index, customPrompt) {
  const letter = String.fromCharCode(65 + index);
  if (type === "custom") {
    const trimmed = (customPrompt || "").trim();
    const short = trimmed.length > 50 ? `${trimmed.slice(0, 50)}…` : trimmed;
    return `Section ${letter}: Custom — ${short}`;
  }
  return `Section ${letter}: ${TYPE_LABELS[type] || type}`;
}

// Checks the branding block (text lengths, logo type/size/content) and
// replaces it on `holder` with the cleaned version. Returns an error message
// or null. `holder` is a request body or an assessment payload.
function applyCleanBranding(holder) {
  const { branding, error } = cleanBranding(holder.branding);
  if (error) return error;
  holder.branding = branding;
  return null;
}

// Enforces the admin-set platform limits on a generation request (category,
// number of sections, total questions). Returns an error message or null.
function platformLimitError({ category, sections }) {
  const questionCount = (Array.isArray(sections) ? sections : []).reduce((sum, s) => sum + (Number(s && s.count) || 0), 0);
  return settingsService.checkLimits({ category, sectionCount: sections.length, questionCount });
}

// ---------- Guest free-generation cap ----------
// Returns an error message if the guest has used up their free tries,
// otherwise reserves one and returns null. Signed-in users are never capped.
function reserveGuestSlot(req) {
  if (req.user) return null;
  const used = guestUsageByIp.get(req.ip) || 0;
  if (used >= GUEST_CAP) {
    return `Free limit reached (${GUEST_CAP} generations). Please sign up or log in to keep generating.`;
  }
  guestUsageByIp.set(req.ip, used + 1);
  return null;
}

// A generation that failed (or was abandoned) shouldn't cost a guest a try.
function refundGuestSlot(req) {
  if (!req.user) guestUsageByIp.set(req.ip, Math.max(0, (guestUsageByIp.get(req.ip) || 1) - 1));
}

// A fixed section difficulty is enforced on every question (the AI is told,
// but this guarantees it). "Mixed" keeps the AI's own per-question rating.
function resolveQuestionDifficulty(question, sectionType, sectionDifficulty) {
  const level = effectiveLevel(sectionType, sectionDifficulty);
  if (level !== "mixed") return level;
  const own = question.difficulty === "medium" ? "moderate" : question.difficulty;
  return QUESTION_DIFFICULTIES.includes(own) ? own : "moderate";
}

// ---------- 1. AI-based generation ("Generate for me") ----------
// The paper is built section by section: each section is one question type
// (MCQ / Multi-correct MCQ / Error-Finding / Coding / Custom) with its own
// question count, marks-per-question and difficulty. Marks always come from
// the section, never from a question's difficulty - a "hard" question can be
// worth as little as 1 mark if that's what its section says. A "custom"
// section lets the person describe what they want in their own words; the
// AI then picks whichever concrete type (mcq/msq/short/coding/error-finding)
// fits that description best, per question.
//
// Sections are written ONE AFTER ANOTHER (not in parallel) so each section
// is told which questions already exist and can avoid repeating them. That
// is slower than parallel, which is why progress is reported as it goes.
//
// hooks: { onSectionStart, onSectionDone, isCancelled } - all optional.
async function buildAssessment(body, hooks = {}) {
  const {
    topic,
    category = "technical",
    sections = [],
    totalDurationMinutes = 0,
    negativeMarking = { enabled: false, value: 0 },
    includeAnswerKey = true,
    branding = {},
  } = body;

  const allQuestions = [];
  const sectionDefs = [];
  const existingTexts = []; // every question so far, handed to each later section

  for (let i = 0; i < sections.length; i++) {
    if (hooks.isCancelled && hooks.isCancelled()) {
      const cancelled = new Error("Generation cancelled.");
      cancelled.cancelled = true;
      throw cancelled;
    }

    const section = sections[i];
    const type = section.type;
    const count = Number(section.count);
    const marksPerQuestion = Number(section.marksPerQuestion) || 1;
    const difficulty = DIFFICULTIES.includes(section.difficulty) ? section.difficulty : "mixed";
    const customPrompt = type === "custom" ? (section.customPrompt || "").trim() : undefined;
    const sectionLabel = sectionLabelFor(type, i, customPrompt);
    const allowedTypes = type === "custom" ? QUESTION_TYPES : [type];

    if (hooks.onSectionStart) hooks.onSectionStart({ index: i, label: sectionLabel, total: sections.length });

    let generated;
    try {
      generated = await aiService.generateUniqueSectionQuestions({
        topic,
        category,
        type,
        count,
        customPrompt,
        difficulty,
        avoid: existingTexts,
      });
      const issue = aiService.validateSectionSet(generated, count, { allowedTypes });
      if (issue) throw new Error(issue);
    } catch (err) {
      const failure = new Error(`Generation failed for "${TYPE_LABELS[type] || type}": ${err.message}`);
      failure.isGenerationFailure = true;
      throw failure;
    }

    generated.forEach((q) => {
      // Fixed-type sections force the type (defensive - it's already
      // validated to match); custom sections keep whatever concrete type
      // the AI picked for that individual question.
      const resolvedType = type === "custom" ? q.type : type;
      allQuestions.push({
        ...q,
        type: resolvedType,
        difficulty: resolveQuestionDifficulty(q, resolvedType, difficulty),
        marks: marksPerQuestion,
        section: sectionLabel,
        ...(type === "custom" ? { customPrompt } : {}),
      });
      existingTexts.push(q.text);
    });
    sectionDefs.push({
      label: sectionLabel,
      type,
      count,
      marksPerQuestion,
      difficulty,
      ...(type === "custom" ? { customPrompt } : {}),
    });

    if (hooks.onSectionDone) {
      hooks.onSectionDone({ index: i, label: sectionLabel, done: i + 1, total: sections.length });
    }
  }

  const totalQuestions = allQuestions.length;
  const totalMarks = allQuestions.reduce((sum, q) => sum + (q.marks || 0), 0);

  // Not persisted yet - lives only in this request/response until the user
  // clicks "Save to account".
  return {
    mode: "generated",
    topic,
    category,
    sections: sectionDefs,
    totalQuestions,
    totalMarks,
    totalDurationMinutes,
    negativeMarking,
    includeAnswerKey,
    branding,
    questions: allQuestions,
    aiUsage: { estimatedCostUSD: aiService.estimateCostUSD(totalQuestions) },
  };
}

// One-shot version: waits for the whole paper, then answers once. Kept for
// anything that doesn't need progress (and for older clients). The app's own
// Generate page uses the streaming version below.
async function generateAssessment(req, res, next) {
  try {
    const { topic, category = "technical", sections = [] } = req.body;
    const validationError = isValidGenerationRequest({ topic, category, sections });
    if (validationError) return res.status(400).json({ message: validationError });

    const brandingError = applyCleanBranding(req.body);
    if (brandingError) return res.status(400).json({ message: brandingError });

    const limitError = platformLimitError({ category, sections });
    if (limitError) return res.status(400).json({ message: limitError });

    const capMessage = reserveGuestSlot(req);
    if (capMessage) return res.status(403).json({ message: capMessage });

    try {
      const assessment = await buildAssessment(req.body);
      return res.json({ assessment });
    } catch (err) {
      refundGuestSlot(req);
      if (err.isGenerationFailure) return res.status(502).json({ message: err.message });
      throw err;
    }
  } catch (err) {
    next(err);
  }
}

// Streaming version: same work, but reports progress as newline-delimited
// JSON while it goes, so the page can show "Section 2 of 3 done...".
// Events: start, section_start, section_done, ping (keep-alive), result, error.
// One request carries the whole thing, so it costs one slot against the
// rate limiters instead of one per progress check, and it notices when the
// person leaves the page so it stops spending AI calls on a paper nobody
// will see.
async function generateAssessmentStream(req, res, next) {
  try {
    const { topic, category = "technical", sections = [] } = req.body;
    const validationError = isValidGenerationRequest({ topic, category, sections });
    if (validationError) return res.status(400).json({ message: validationError });

    const brandingError = applyCleanBranding(req.body);
    if (brandingError) return res.status(400).json({ message: brandingError });

    const limitError = platformLimitError({ category, sections });
    if (limitError) return res.status(400).json({ message: limitError });

    const capMessage = reserveGuestSlot(req);
    if (capMessage) return res.status(403).json({ message: capMessage });

    // "no-transform" stops the compression middleware from buffering the
    // stream; without it progress would arrive all at once at the end.
    res.status(200);
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    let cancelled = false;
    let refunded = false;
    const refundOnce = () => {
      if (!refunded) {
        refunded = true;
        refundGuestSlot(req);
      }
    };
    // 'close' on the RESPONSE fires when the browser disconnects; checking
    // writableFinished tells that apart from our own normal res.end().
    res.on("close", () => {
      if (!res.writableFinished) cancelled = true;
    });

    const send = (event) => {
      if (cancelled || res.writableEnded) return;
      res.write(`${JSON.stringify(event)}\n`);
      if (typeof res.flush === "function") res.flush();
    };

    // A single AI call can take a minute; keep the connection visibly alive.
    const heartbeat = setInterval(() => send({ event: "ping" }), 10000);

    try {
      send({
        event: "start",
        total: sections.length,
        sections: sections.map((s, i) =>
          sectionLabelFor(s.type, i, s.type === "custom" ? (s.customPrompt || "").trim() : undefined)
        ),
      });

      const assessment = await buildAssessment(req.body, {
        isCancelled: () => cancelled,
        onSectionStart: ({ index, label, total }) => send({ event: "section_start", index, label, total }),
        onSectionDone: ({ index, label, done, total }) => send({ event: "section_done", index, label, done, total }),
      });

      if (cancelled) refundOnce();
      else send({ event: "result", assessment });
    } catch (err) {
      refundOnce();
      if (!err.cancelled) {
        if (!err.isGenerationFailure) console.error("Streaming generation error:", err);
        send({
          event: "error",
          message: err.isGenerationFailure ? err.message : "Something went wrong while generating. Please try again.",
        });
      }
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }
  } catch (err) {
    // Only reachable before streaming starts, so a normal error response is still possible.
    next(err);
  }
}

// ---------- 2. Regenerate a single question ----------
async function regenerateQuestion(req, res, next) {
  try {
    const { topic, category = "technical", type, customPrompt, difficulty, existingQuestions } = req.body;
    if (!topic || !type) return res.status(400).json({ message: "topic and type are required." });
    const limitError = settingsService.checkLimits({ category });
    if (limitError) return res.status(400).json({ message: limitError });

    // Every question already in the paper (including the one being replaced),
    // so the new question is genuinely different from all of them.
    const avoid = Array.isArray(existingQuestions)
      ? existingQuestions
          .filter((t) => typeof t === "string")
          .slice(0, 150)
          .map((t) => t.slice(0, 400))
      : [];
    const level = DIFFICULTIES.includes(difficulty) ? difficulty : "mixed";

    const question = await aiService.regenerateSingleQuestion({
      topic,
      category,
      type,
      customPrompt,
      difficulty: level,
      avoid,
    });
    // For a custom description the AI may pick a different concrete type
    // than last time (e.g. mcq vs short) - that's fine, don't force it.
    // For a fixed type, force it defensively in case the AI didn't comply.
    const concreteType = type === "custom" ? question.type : type;
    res.json({
      question: {
        ...question,
        type: concreteType,
        difficulty: resolveQuestionDifficulty(question, concreteType, level),
      },
    });
  } catch (err) {
    next(err);
  }
}

// ---------- 3. Build Your Own (manual) ----------
async function buildManualAssessment(req, res, next) {
  try {
    const {
      topic,
      category = "technical",
      questions = [],
      totalDurationMinutes = 0,
      negativeMarking = { enabled: false, value: 0 },
      includeAnswerKey = true,
      branding = {},
    } = req.body;

    if (!topic || !topic.trim()) return res.status(400).json({ message: "Topic/title is required." });
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ message: "Add at least one question." });
    }
    const limitError = settingsService.checkLimits({ category, questionCount: questions.length });
    if (limitError) return res.status(400).json({ message: limitError });
    const brandingHolder = { branding: req.body.branding };
    const brandingError = applyCleanBranding(brandingHolder);
    if (brandingError) return res.status(400).json({ message: brandingError });
    const cleanedBranding = brandingHolder.branding;

    const totalMarks = questions.reduce((sum, q) => sum + (Number(q.marks) || 1), 0);

    const preview = {
      mode: "manual",
      topic,
      category,
      totalQuestions: questions.length,
      totalMarks,
      totalDurationMinutes,
      negativeMarking,
      includeAnswerKey,
      branding: cleanedBranding,
      questions,
      aiUsage: { estimatedCostUSD: 0 },
    };

    res.json({ assessment: preview });
  } catch (err) {
    next(err);
  }
}

// ---------- 4. Save assessment (logged-in users only) ----------
async function saveAssessment(req, res, next) {
  try {
    if (!req.user) return res.status(401).json({ message: "Log in to save an assessment." });
    const payload = req.body.assessment;
    if (!payload) return res.status(400).json({ message: "No assessment payload provided." });
    const brandingError = applyCleanBranding(payload);
    if (brandingError) return res.status(400).json({ message: brandingError });

    const assessment = Assessments.insert({
      user: req.user._id,
      mode: payload.mode,
      topic: payload.topic,
      category: payload.category,
      sections: payload.sections || [],
      totalQuestions: payload.totalQuestions,
      totalMarks: payload.totalMarks,
      questions: [], // filled in below once question ids exist
      totalDurationMinutes: payload.totalDurationMinutes,
      negativeMarking: payload.negativeMarking,
      includeAnswerKey: payload.includeAnswerKey,
      branding: payload.branding,
      aiUsage: payload.aiUsage || { estimatedCostUSD: 0 },
      isShareable: false,
      shareSlug: null,
      attempts: [],
    });

    const questionDocs = Questions.insertMany(
      payload.questions.map((q) => ({
        assessment: assessment._id,
        text: q.text,
        type: q.type,
        options: q.options || [],
        correctAnswer: q.correctAnswer || "",
        explanation: q.explanation || "",
        difficulty: q.difficulty || "moderate",
        section: q.section || "",
        customPrompt: q.customPrompt || "",
        marks: Number(q.marks) || 1,
        testCases: q.type === "coding" ? cleanTestCases(q.testCases) : [],
        source: payload.mode === "manual" ? "manual" : "ai",
        moderation: { status: "pending", note: "" },
      }))
    );

    Assessments.update(assessment._id, { questions: questionDocs.map((q) => q._id) });

    // Keep a PDF and DOCX copy with the saved assessment. If storage fails
    // the save still succeeds - the file is rebuilt on the next download.
    await assessmentFiles.generateAll(assessment._id);
    const saved = Assessments.findById(assessment._id);

    res.status(201).json({
      assessmentId: assessment._id,
      files: assessmentFiles.publicFiles(saved && saved.files),
    });
  } catch (err) {
    next(err);
  }
}

// ---------- 5. Export (works for both saved and not-yet-saved payloads) ----------
function slugifyName(text) {
  return (text || "assessment").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

async function exportPdf(req, res, next) {
  try {
    const payload = req.body.assessment;
    if (!payload) return res.status(400).json({ message: "No assessment payload provided." });
    const brandingError = applyCleanBranding(payload);
    if (brandingError) return res.status(400).json({ message: brandingError });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${slugifyName(payload.topic)}.pdf"`);

    const doc = buildAssessmentPDF(payload, { includeAnswerKey: payload.includeAnswerKey });
    doc.pipe(res);
    doc.end();
  } catch (err) {
    next(err);
  }
}

async function exportDocx(req, res, next) {
  try {
    const payload = req.body.assessment;
    if (!payload) return res.status(400).json({ message: "No assessment payload provided." });
    const brandingError = applyCleanBranding(payload);
    if (brandingError) return res.status(400).json({ message: brandingError });

    const buffer = await buildAssessmentDOCX(payload, { includeAnswerKey: payload.includeAnswerKey });
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${slugifyName(payload.topic)}.docx"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

function exportJson(req, res) {
  const payload = req.body.assessment;
  if (!payload) return res.status(400).json({ message: "No assessment payload provided." });
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", `attachment; filename="${slugifyName(payload.topic)}.json"`);
  res.send(JSON.stringify(payload, null, 2));
}

function exportCsv(req, res) {
  const payload = req.body.assessment;
  if (!payload) return res.status(400).json({ message: "No assessment payload provided." });

  const escape = (val = "") => `"${String(val).replace(/"/g, '""')}"`;
  const header = ["#", "Section", "Type", "Marks", "Question", "Options", "Correct Answer", "Explanation"];
  const rows = payload.questions.map((q, i) => [
    i + 1,
    q.section || "",
    q.type,
    q.marks || 1,
    q.text,
    (q.options || []).join(" | "),
    q.correctAnswer || "",
    q.explanation || "",
  ]);

  const csv = [header, ...rows].map((r) => r.map(escape).join(",")).join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="${slugifyName(payload.topic)}.csv"`);
  res.send(csv);
}

// ---------- 6. Randomized versions (2-3 shuffled papers) ----------
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function generateVersions(req, res, next) {
  try {
    const payload = req.body.assessment;
    const count = Math.min(Math.max(Number(req.body.count) || 2, 2), 3);
    if (!payload) return res.status(400).json({ message: "No assessment payload provided." });

    const labels = ["Version A", "Version B", "Version C"].slice(0, count);
    const versions = labels.map((label) => ({
      label,
      questions: shuffle(payload.questions),
    }));

    res.json({ versions });
  } catch (err) {
    next(err);
  }
}

// ---------- 7. History (logged-in users) - search + pagination ----------
async function getHistory(req, res, next) {
  try {
    const { search = "", category = "", page = 1, limit = 9 } = req.query;
    const searchLower = search.toLowerCase();

    const filterFn = (a) =>
      a.user === req.user._id &&
      (!search || a.topic.toLowerCase().includes(searchLower)) &&
      (!category || a.category === category);

    const all = Assessments.find(filterFn).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const pageNum = Math.max(1, Number(page));
    const limitNum = Math.min(50, Math.max(1, Number(limit)));
    const start = (pageNum - 1) * limitNum;
    const pageItems = all
      .slice(start, start + limitNum)
      .map(({ attempts, sessions, ...rest }) => ({
        ...assessmentFiles.publicAssessment(rest),
        attemptCount: (attempts || []).length,
        // attempts with a written answer still waiting for the teacher
        pendingReviewCount: (attempts || []).filter((a) => (a.pendingCount || 0) > 0).length,
        // submitted attempts whose result the teacher hasn't finalized yet
        toFinalizeCount: (attempts || []).filter((a) => !isFinal(a)).length,
        // The list doesn't need every logo's bytes - just whether there is one.
        branding: stripLogo(rest.branding),
      }));

    res.json({ assessments: pageItems, total: all.length, page: pageNum, pages: Math.ceil(all.length / limitNum) || 1 });
  } catch (err) {
    next(err);
  }
}

function attachQuestions(assessment) {
  const questions = assessment.questions.map((id) => Questions.findById(id)).filter(Boolean);
  return { ...assessment, questions };
}

async function getOne(req, res, next) {
  try {
    const assessment = Assessments.findOne((a) => a._id === req.params.id && a.user === req.user._id);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    res.json({ assessment: assessmentFiles.publicAssessment(attachQuestions(assessment)) });
  } catch (err) {
    next(err);
  }
}

// ---------- 7a. Download the stored PDF/DOCX of a saved assessment ----------
// Served through the app (owner only) rather than as a raw storage link, so
// the answer key inside never sits behind a public URL.
async function downloadFile(req, res, next) {
  try {
    const { format } = req.params;
    if (!storage.FORMATS[format]) return res.status(400).json({ message: "Format must be pdf or docx." });

    const assessment = Assessments.findOne((a) => a._id === req.params.id && a.user === req.user._id);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });

    const { buffer } = await assessmentFiles.getOrRebuild(assessment, format);
    res.setHeader("Content-Type", storage.FORMATS[format].mime);
    res.setHeader("Content-Disposition", `attachment; filename="${slugifyName(assessment.topic)}.${format}"`);
    res.setHeader("Content-Length", buffer.length);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

// ---------- 7b. Delete a saved assessment (owner only) ----------
async function deleteAssessment(req, res, next) {
  try {
    const assessment = Assessments.findOne((a) => a._id === req.params.id && a.user === req.user._id);
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });
    await storage.removeAssessmentFiles(assessment.files);
    Questions.removeMany((q) => assessment.questions.includes(q._id));
    Assessments.remove(assessment._id);
    res.json({ message: "Assessment deleted." });
  } catch (err) {
    next(err);
  }
}

// ---------- Public platform limits (so the forms can match them) ----------
function getPlatformSettings(req, res) {
  res.json({ settings: settingsService.publicSettings() });
}

module.exports = {
  generateAssessment,
  generateAssessmentStream,
  regenerateQuestion,
  buildManualAssessment,
  saveAssessment,
  exportPdf,
  exportDocx,
  exportJson,
  exportCsv,
  generateVersions,
  getHistory,
  getOne,
  downloadFile,
  getPlatformSettings,
  deleteAssessment,
};
