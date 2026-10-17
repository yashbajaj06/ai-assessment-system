const fs = require("fs");
const { attemptOverview } = require("./attemptController");
const { Users, Assessments, Questions, ModerationLogs } = require("../models");
const { DATA_FILE } = require("../data/paths");
const { backend } = require("../data");
const assessmentFiles = require("../services/assessmentFiles");
const { stripLogo } = require("../utils/branding");
const settingsService = require("../services/settingsService");
const analyticsService = require("../services/analyticsService");

function toPublicUser({ password, ...rest }) {
  return rest;
}

// GET /api/admin/backup - streams the raw database file as a download.
// Deliberately includes everything (including hashed passwords and one-time
// token hashes) because a backup that omits them wouldn't actually restore
// a working system - this mirrors any real database backup, which always
// contains hashed credentials; they're one-way hashes, not plaintext.
function getBackup(req, res, next) {
  const stamp0 = new Date().toISOString().replace(/[:.]/g, "-");
  if (backend.name !== "json-file") {
    // MongoDB: build the same JSON shape from the live data.
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="db-backup-${stamp0}.json"`);
    return res.send(JSON.stringify(backend.snapshot(), null, 2));
  }
  fs.stat(DATA_FILE, (statErr) => {
    if (statErr) {
      return res.status(404).json({ message: "No database file exists yet." });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="db-backup-${stamp}.json"`);
    const stream = fs.createReadStream(DATA_FILE);
    stream.on("error", next);
    stream.pipe(res);
  });
}

// GET /api/admin/users?search=&page=&limit=
async function listUsers(req, res, next) {
  try {
    const { search = "", page = 1, limit = 10 } = req.query;
    const searchLower = search.toLowerCase();
    const filterFn = (u) =>
      !search || u.name.toLowerCase().includes(searchLower) || u.email.toLowerCase().includes(searchLower);

    const all = Users.find(filterFn)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map(toPublicUser);

    const pageNum = Math.max(1, Number(page));
    const limitNum = Math.min(50, Math.max(1, Number(limit)));
    const start = (pageNum - 1) * limitNum;

    res.json({
      users: all.slice(start, start + limitNum),
      total: all.length,
      page: pageNum,
      pages: Math.ceil(all.length / limitNum) || 1,
    });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/users/:id/toggle-disable
async function toggleDisableUser(req, res, next) {
  try {
    const user = Users.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    if (user.role === "admin") return res.status(400).json({ message: "Admin accounts can't be disabled here." });
    const updated = Users.update(user._id, { isDisabled: !user.isDisabled });
    res.json({ id: updated._id, isDisabled: updated.isDisabled });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/assessments?search=&page=&limit= - every assessment, any user
async function listAllAssessments(req, res, next) {
  try {
    const { search = "", page = 1, limit = 12 } = req.query;
    const searchLower = search.toLowerCase();
    const filterFn = (a) => !search || a.topic.toLowerCase().includes(searchLower);

    const all = Assessments.find(filterFn)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((full) => {
        const { attempts, sessions, ...rest } = full;
        const owner = Users.findById(rest.user);
        return {
          ...attemptOverview(full),
          isShareable: !!rest.isShareable,
          ...assessmentFiles.publicAssessment(rest),
          branding: stripLogo(rest.branding),
          user: owner ? { name: owner.name, email: owner.email } : null,
        };
      });

    const pageNum = Math.max(1, Number(page));
    const limitNum = Math.min(50, Math.max(1, Number(limit)));
    const start = (pageNum - 1) * limitNum;

    res.json({
      assessments: all.slice(start, start + limitNum),
      total: all.length,
      page: pageNum,
      pages: Math.ceil(all.length / limitNum) || 1,
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/questions?status=pending
async function listQuestionsForModeration(req, res, next) {
  try {
    const status = req.query.status || "pending";
    const questions = Questions.find((q) => q.moderation && q.moderation.status === status)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((q) => {
        const assessment = Assessments.findById(q.assessment);
        return { ...q, assessment: assessment ? { topic: assessment.topic, category: assessment.category } : null };
      });
    res.json({ questions });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/questions/:id/moderate  { action, note, edits }
async function moderateQuestion(req, res, next) {
  try {
    const { action, note = "", edits = {} } = req.body; // action: approved | edited | removed | flagged
    const question = Questions.findById(req.params.id);
    if (!question) return res.status(404).json({ message: "Question not found." });

    let updates = { moderation: { ...question.moderation, note } };
    if (action === "edited") {
      updates = { ...updates, ...edits, moderation: { status: "approved", note } };
    } else if (action === "removed") {
      updates.moderation.status = "removed";
    } else if (action === "approved") {
      updates.moderation.status = "approved";
    } else if (action === "flagged") {
      updates.moderation.status = "flagged";
    } else {
      return res.status(400).json({ message: "Invalid moderation action." });
    }

    const updated = Questions.update(question._id, updates);

    // An edited or removed question changes what the saved paper says, so the
    // stored PDF/DOCX are out of date - drop them, the next download rebuilds.
    if ((action === "edited" || action === "removed") && question.assessment) {
      await assessmentFiles.invalidate(question.assessment);
    }

    ModerationLogs.insert({
      question: question._id,
      admin: req.user._id,
      action,
      note,
    });

    res.json({ question: updated });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/stats
async function getStats(req, res, next) {
  try {
    const totalUsers = Users.count();
    const totalAssessments = Assessments.count();
    const totalQuestions = Questions.count();
    const allAssessments = Assessments.find();

    const topicCounts = {};
    const categoryCounts = {};
    const dailyCounts = {};
    let totalEstimatedAiCostUSD = 0;

    for (const a of allAssessments) {
      // "Java" and "java " are the same topic - count them together, and show
      // whichever spelling is used most.
      const topicKey = analyticsService.normalizeTopic(a.topic);
      const entry = topicCounts[topicKey] || (topicCounts[topicKey] = { count: 0, names: {} });
      entry.count += 1;
      const spelled = String(a.topic || "").trim() || "(untitled)";
      entry.names[spelled] = (entry.names[spelled] || 0) + 1;
      categoryCounts[a.category] = (categoryCounts[a.category] || 0) + 1;
      const day = (a.createdAt || "").slice(0, 10);
      if (day) dailyCounts[day] = (dailyCounts[day] || 0) + 1;
      if (a.mode === "generated") totalEstimatedAiCostUSD += a.aiUsage?.estimatedCostUSD || 0;
    }

    const topicBreakdown = Object.values(topicCounts)
      .map(({ count, names }) => ({
        _id: Object.entries(names).sort((x, y) => y[1] - x[1])[0][0],
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const categoryBreakdown = Object.entries(categoryCounts).map(([_id, count]) => ({ _id, count }));

    const dailyVolume = Object.entries(dailyCounts)
      .map(([_id, count]) => ({ _id, count }))
      .sort((a, b) => (a._id > b._id ? 1 : -1))
      .slice(-30);

    let totalAttempts = 0;
    let pctSum = 0;
    let awaitingReview = 0;
    for (const a of allAssessments) {
      const o = attemptOverview(a);
      totalAttempts += o.attemptCount;
      pctSum += o.averagePercentage * o.attemptCount;
      awaitingReview += o.pendingReviewCount;
    }

    res.json({
      totalAttempts,
      averageScorePercentage: totalAttempts ? Math.round((pctSum / totalAttempts) * 10) / 10 : 0,
      attemptsAwaitingReview: awaitingReview,
      totalUsers,
      totalAssessments,
      totalQuestions,
      topicBreakdown,
      categoryBreakdown,
      dailyVolume,
      totalEstimatedAiCostUSD: Number(totalEstimatedAiCostUSD.toFixed(4)),
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/analytics?days=30 - trends over time + topic heatmap
function getAnalytics(req, res, next) {
  try {
    const data = analyticsService.buildAnalytics(
      { assessments: Assessments.find(), users: Users.find() },
      { days: req.query.days }
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
}

// PUT /api/admin/settings - platform-wide defaults
// Validated, saved to the database (survives restarts), and enforced by the
// generation and manual-build endpoints - see services/settingsService.js.
function updatePlatformDefaults(req, res, next) {
  try {
    const { settings, error } = settingsService.updateSettings(req.body, req.user._id);
    if (error) return res.status(400).json({ message: error });
    res.json({ defaults: settings });
  } catch (err) {
    next(err);
  }
}

function getPlatformDefaults(req, res) {
  res.json({ defaults: settingsService.getSettings() });
}

module.exports = {
  listUsers,
  toggleDisableUser,
  listAllAssessments,
  listQuestionsForModeration,
  moderateQuestion,
  getStats,
  getAnalytics,
  updatePlatformDefaults,
  getPlatformDefaults,
  getBackup,
};
