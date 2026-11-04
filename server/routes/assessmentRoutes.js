const express = require("express");
const ctrl = require("../controllers/assessmentController");
const attempts = require("../controllers/attemptController");
const { attachUserIfPresent, requireAuth } = require("../middleware/authMiddleware");
const { generationLimiter } = require("../middleware/rateLimiters");
const { keepCandidatesOut } = require("../middleware/roleMiddleware");

const router = express.Router();

// A candidate (student) account can open assessments through the shared link and nothing else here.
router.use(keepCandidatesOut(["/shared/"]));

// Guests are allowed on generate/build/export (Section 4.2) - just attach user if present.
// The two routes that actually call an AI provider get the tighter, cost-aware limiter.
router.post("/generate", generationLimiter, attachUserIfPresent, ctrl.generateAssessment);
router.post("/generate/stream", generationLimiter, attachUserIfPresent, ctrl.generateAssessmentStream);
router.post("/regenerate-question", generationLimiter, attachUserIfPresent, ctrl.regenerateQuestion);
router.post("/build-manual", attachUserIfPresent, ctrl.buildManualAssessment);
router.post("/versions", attachUserIfPresent, ctrl.generateVersions);
router.post("/export/pdf", attachUserIfPresent, ctrl.exportPdf);
router.post("/export/docx", attachUserIfPresent, ctrl.exportDocx);
router.post("/export/json", attachUserIfPresent, ctrl.exportJson);
router.post("/export/csv", attachUserIfPresent, ctrl.exportCsv);

// Public, read-only: the limits an admin has set, so forms can match them.
// Must stay above "/:id" or "settings" would be read as an assessment id.
router.get("/settings", ctrl.getPlatformSettings);

// Logged-in only
router.post("/save", requireAuth, ctrl.saveAssessment);
router.get("/history", requireAuth, ctrl.getHistory);
router.get("/:id", requireAuth, ctrl.getOne);
router.get("/:id/files/:format", requireAuth, ctrl.downloadFile);
router.delete("/:id", requireAuth, ctrl.deleteAssessment);
router.post("/:id/share", requireAuth, attempts.makeShareable);

// The owner's view of online attempts: results, one student's answers,
// manual grading, deleting an attempt, CSV download.
router.get("/:id/attempts", requireAuth, attempts.listAttempts);
router.get("/:id/question-analytics", requireAuth, attempts.getQuestionAnalytics);
router.get("/:id/attempts.csv", requireAuth, attempts.exportAttemptsCsv);
router.get("/:id/attempts/:attemptId", requireAuth, attempts.getAttempt);
router.get("/:id/attempts/:attemptId/marksheet.pdf", requireAuth, attempts.ownerMarksheet);
router.post("/:id/attempts/:attemptId/marksheet/email", requireAuth, attempts.ownerEmailMarksheet);
router.patch("/:id/attempts/:attemptId/grade", requireAuth, attempts.gradeAttemptManually);
// Results stay hidden from students until the teacher finalizes them.
router.post("/:id/attempts/finalize-all", requireAuth, attempts.finalizeAll);
router.post("/:id/attempts/ai-mark-all", requireAuth, attempts.aiMarkAll);
router.post("/:id/attempts/:attemptId/ai-mark", requireAuth, attempts.aiMarkAttempt);
router.post("/:id/attempts/:attemptId/finalize", requireAuth, attempts.finalizeAttempt);
router.post("/:id/attempts/:attemptId/unfinalize", requireAuth, attempts.unfinalizeAttempt);
router.delete("/:id/attempts/:attemptId", requireAuth, attempts.deleteAttempt);

// Public shareable attempt link - no auth at all
router.get("/shared/:slug/info", attempts.getShareInfo);
router.post("/shared/:slug/start", attachUserIfPresent, attempts.startAttempt);
router.post("/shared/:slug/submit", attachUserIfPresent, attempts.submitAttempt);
router.put("/shared/:slug/draft", attachUserIfPresent, attempts.saveDraft);
router.post("/shared/:slug/run-code", attachUserIfPresent, attempts.runCode);
router.get("/shared/:slug/marksheet.pdf", attempts.sharedMarksheet);
router.post("/shared/:slug/marksheet/email", attempts.sharedEmailMarksheet);
router.get("/shared/:slug/result/:receiptId", attempts.getSharedResult);
router.get("/shared/:slug/leaderboard", attempts.getLeaderboard);

module.exports = router;
