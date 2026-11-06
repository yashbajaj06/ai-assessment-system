/**
 * Batches: a trainer's groups of candidates, and the assessments given to them.
 * A trainer works only with their own batches and candidates; admins and the
 * super admin can work with everyone's.
 */
const { nanoid } = require("nanoid");
const { Users, Batches, Assessments } = require("../models");
const accounts = require("../services/accountService");
const { roleOf, isAdminOrAbove } = require("../utils/roles");
const { canManage, rolesCreatableBy } = require("../utils/permissions");
const { isFinal } = require("../utils/finalized");
const { scheduleStatus } = require("../utils/schedule");
const { toCsv } = require("../utils/csv");
const attemptCtrl = require("./attemptController");
const emailService = require("../services/emailService");

const MAX_BATCH_NAME = 80;
const MAX_BATCH_SIZE = 500;

const mine = (user, batch) => isAdminOrAbove(user) || batch.trainerId === user._id;
const findBatch = (req) => {
  const batch = Batches.findById(req.params.id);
  return batch && mine(req.user, batch) ? batch : null;
};

function publicCandidate(u) {
  return {
    id: u._id,
    name: u.name,
    email: u.email,
    role: roleOf(u),
    candidateId: u.candidateId || "",
    isDisabled: !!u.isDisabled,
    createdAt: u.createdAt,
  };
}

function assessmentLine(assessment) {
  return {
    id: assessment._id,
    topic: assessment.topic,
    slug: assessment.shareSlug || null,
    totalQuestions: (assessment.questions || []).length,
    status: scheduleStatus(assessment.schedule),
    attempts: (assessment.attempts || []).length,
  };
}

// What kind of people a batch holds. Older batches hold candidates.
const memberRoleOf = (batch) => batch.memberRole || "candidate";
// A person may start a batch of any role they can create, except Super Admins.
const batchRolesFor = (user) => rolesCreatableBy(user).filter((r) => r !== "super_admin");

function describe(batch, { full = false } = {}) {
  const trainer = Users.findById(batch.trainerId);
  const candidates = (batch.candidateIds || []).map((id) => Users.findById(id)).filter(Boolean);
  const assessments = (batch.assessmentIds || []).map((id) => Assessments.findById(id)).filter(Boolean);
  const base = {
    id: batch._id,
    name: batch.name,
    memberRole: memberRoleOf(batch),
    description: batch.description || "",
    trainer: trainer ? { id: trainer._id, name: trainer.name } : null,
    candidateCount: candidates.length,
    assessmentCount: assessments.length,
    createdAt: batch.createdAt,
  };
  if (!full) return base;
  return { ...base, candidates: candidates.map(publicCandidate), assessments: assessments.map(assessmentLine) };
}

function cleanText(raw, max) {
  return String(raw || "").trim().slice(0, max);
}

// GET /api/batches
function listBatches(req, res) {
  const all = Batches.find((b) => mine(req.user, b)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ batchRoles: batchRolesFor(req.user), batches: all.map((b) => describe(b)) });
}

// POST /api/batches { name, description }
function createBatch(req, res) {
  const name = cleanText(req.body && req.body.name, MAX_BATCH_NAME);
  if (!name) return res.status(400).json({ message: "Give the batch a name." });
  const memberRole = (req.body && req.body.memberRole) || "candidate";
  if (!batchRolesFor(req.user).includes(memberRole)) return res.status(403).json({ message: "You can't make a batch of that kind of people." });
  const duplicate = Batches.findOne((b) => b.trainerId === req.user._id && b.name.toLowerCase() === name.toLowerCase());
  if (duplicate) return res.status(409).json({ message: "You already have a batch with that name." });
  const batch = Batches.insert({
    name,
    description: cleanText(req.body.description, 300),
    trainerId: req.user._id,
    memberRole,
    candidateIds: [],
    assessmentIds: [],
  });
  res.status(201).json(describe(batch, { full: true }));
}

function getBatch(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  res.json(describe(batch, { full: true }));
}

function updateBatch(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  const updates = {};
  if (req.body && req.body.name !== undefined) {
    const name = cleanText(req.body.name, MAX_BATCH_NAME);
    if (!name) return res.status(400).json({ message: "Give the batch a name." });
    updates.name = name;
  }
  if (req.body && req.body.description !== undefined) updates.description = cleanText(req.body.description, 300);
  res.json(describe(Batches.update(batch._id, updates), { full: true }));
}

function deleteBatch(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  Batches.remove(batch._id);
  res.json({ message: "Batch deleted." });
}

// Candidates a person may put in a batch: their own, or any for an admin.
const usableCandidate = (user, id, batch) => {
  const c = Users.findById(id);
  return c && canManage(user, c) && roleOf(c) === memberRoleOf(batch) ? c : null;
};

// POST /api/batches/:id/candidates { candidateIds: [...] }
function addCandidates(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  const ids = Array.isArray(req.body && req.body.candidateIds) ? req.body.candidateIds : [];
  const current = new Set(batch.candidateIds || []);
  let added = 0;
  for (const id of ids) {
    if (current.has(id) || !usableCandidate(req.user, id, batch)) continue;
    if (current.size >= MAX_BATCH_SIZE) return res.status(400).json({ message: `A batch holds up to ${MAX_BATCH_SIZE} candidates.` });
    current.add(id);
    added += 1;
  }
  const updated = Batches.update(batch._id, { candidateIds: [...current] });
  res.json({ added, batch: describe(updated, { full: true }) });
}

function removeCandidate(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  const updated = Batches.update(batch._id, { candidateIds: (batch.candidateIds || []).filter((id) => id !== req.params.candidateId) });
  res.json(describe(updated, { full: true }));
}

// POST /api/batches/:id/assessments { assessmentId }
// Giving an assessment to a batch also switches its link on, and from then on
// only the batch's candidates can open it.
function addAssessment(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  const id = req.body && req.body.assessmentId;
  const assessment = Assessments.findOne((a) => a._id === id && (a.user === req.user._id || isAdminOrAbove(req.user)));
  if (!assessment) return res.status(404).json({ message: "Assessment not found." });
  if (!(assessment.questions || []).length) return res.status(400).json({ message: "That assessment has no questions yet." });
  if (!assessment.isShareable || !assessment.shareSlug) {
    Assessments.update(assessment._id, { isShareable: true, shareSlug: assessment.shareSlug || nanoid(10) });
  }
  const ids = new Set(batch.assessmentIds || []);
  ids.add(assessment._id);
  res.json(describe(Batches.update(batch._id, { assessmentIds: [...ids] }), { full: true }));
}

function removeAssessment(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  const updated = Batches.update(batch._id, { assessmentIds: (batch.assessmentIds || []).filter((id) => id !== req.params.assessmentId) });
  res.json(describe(updated, { full: true }));
}

// ---------- Batch results ----------
// One row per member per assessment: not attempted, submitted (result not
// published yet) or the finalized marks.
function resultRows(batch) {
  const members = (batch.candidateIds || []).map((id) => Users.findById(id)).filter(Boolean);
  const rows = [];
  for (const aid of batch.assessmentIds || []) {
    const assessment = Assessments.findById(aid);
    if (!assessment) continue;
    const questions = attemptCtrl.activeQuestions(assessment);
    for (const m of members) {
      const attempt = (assessment.attempts || []).find((a) => a.userId === m._id);
      const base = { assessment: assessment.topic, name: m.name, email: m.email, candidateId: m.candidateId || "" };
      if (!attempt) {
        rows.push({ ...base, status: "Not attempted", score: null, totalMarks: null, percentage: null, submittedAt: null });
        continue;
      }
      const r = attemptCtrl.summaryRow(assessment, attempt, questions);
      rows.push(
        r.finalized
          ? { ...base, status: "Final", score: r.score, totalMarks: r.totalMarks, percentage: r.percentage, submittedAt: r.submittedAt }
          : { ...base, status: "Submitted, awaiting result", score: null, totalMarks: null, percentage: null, submittedAt: r.submittedAt }
      );
    }
  }
  return rows;
}

// GET /api/batches/:id/results
function batchResults(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  const rows = resultRows(batch);
  res.json({
    rows,
    counts: {
      notAttempted: rows.filter((r) => r.status === "Not attempted").length,
      awaiting: rows.filter((r) => r.status.startsWith("Submitted")).length,
      final: rows.filter((r) => r.status === "Final").length,
    },
  });
}

// GET /api/batches/:id/results.csv
function batchResultsCsv(req, res) {
  const batch = findBatch(req);
  if (!batch) return res.status(404).json({ message: "Batch not found." });
  const head = ["Assessment", "Name", "Email", "Candidate ID", "Status", "Score", "Out of", "Percentage", "Submitted at"];
  const body = resultRows(batch).map((r) => [r.assessment, r.name, r.email, r.candidateId, r.status, r.score, r.totalMarks, r.percentage, r.submittedAt || ""]);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="batch-${batch._id}-results.csv"`);
  res.send(toCsv([head, ...body]));
}

// ---------- Candidates ----------

// GET /api/candidates?search=
function listCandidates(req, res) {
  const q = String((req.query && req.query.search) || "").trim().toLowerCase();
  const rows = Users.find(
    (u) =>
      roleOf(u) === "candidate" &&
      !u.releasedEmail &&
      (isAdminOrAbove(req.user) || u.createdBy === req.user._id) &&
      (!q || [u.name, u.email, u.candidateId].some((v) => String(v || "").toLowerCase().includes(q)))
  ).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const batches = Batches.find((b) => mine(req.user, b));
  res.json({
    candidates: rows.map((u) => ({
      ...publicCandidate(u),
      batches: batches.filter((b) => (b.candidateIds || []).includes(u._id)).map((b) => ({ id: b._id, name: b.name })),
    })),
  });
}

// Adds a created candidate to the batch they were created for.
function placeInBatch(user, batchId, candidateId) {
  if (!batchId) return;
  const batch = Batches.findById(batchId);
  if (!batch || !mine(user, batch)) return;
  const ids = new Set(batch.candidateIds || []);
  if (ids.size >= MAX_BATCH_SIZE) return;
  ids.add(candidateId);
  Batches.update(batch._id, { candidateIds: [...ids] });
}

// POST /api/candidates { name, email, password?, batchId? }
async function createCandidate(req, res, next) {
  try {
    const { name, email, password, batchId } = req.body || {};
    if (batchId) {
      const batch = Batches.findById(batchId);
      if (!batch || !mine(req.user, batch)) return res.status(404).json({ message: "Batch not found." });
    }
    const made = await accounts.createAccount({ name, email, password, role: "candidate", createdBy: req.user._id });
    if (made.error) return res.status(400).json({ message: made.error });
    placeInBatch(req.user, batchId, made.user._id);
    // The password is shown once, here. Only its hash is stored.
    res.status(201).json({ candidate: publicCandidate(made.user), password: made.password });
  } catch (err) {
    next(err);
  }
}

// POST /api/candidates/bulk { rows: [{ name, email }], batchId? }
async function createCandidates(req, res, next) {
  try {
    const { rows, batchId } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ message: "Add at least one candidate." });
    if (rows.length > 200) return res.status(400).json({ message: "Add up to 200 candidates at a time." });
    if (batchId) {
      const batch = Batches.findById(batchId);
      if (!batch || !mine(req.user, batch)) return res.status(404).json({ message: "Batch not found." });
    }
    const results = [];
    for (const row of rows) {
      const made = await accounts.createAccount({ name: row && row.name, email: row && row.email, role: "candidate", createdBy: req.user._id });
      if (made.error) {
        results.push({ email: String((row && row.email) || ""), ok: false, message: made.error });
        continue;
      }
      placeInBatch(req.user, batchId, made.user._id);
      results.push({ email: made.user.email, name: made.user.name, candidateId: made.user.candidateId, ok: true, password: made.password });
    }
    res.status(201).json({ created: results.filter((r) => r.ok).length, results });
  } catch (err) {
    next(err);
  }
}

const ownCandidate = (req) => {
  const c = Users.findById(req.params.id);
  if (!c || roleOf(c) !== "candidate" || c.releasedEmail) return null;
  return isAdminOrAbove(req.user) || c.createdBy === req.user._id ? c : null;
};

// POST /api/candidates/:id/reset-password { password? } - sets the password given, or makes one, and shows it once.
async function resetCandidatePassword(req, res, next) {
  try {
    const c = ownCandidate(req);
    if (!c) return res.status(404).json({ message: "Candidate not found." });
    const done = await accounts.setPassword(c, req.body && req.body.password);
    if (done.error) return res.status(400).json({ message: done.error });
    res.json({ password: done.password });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/candidates/:id/toggle-disable
function toggleCandidate(req, res) {
  const c = ownCandidate(req);
  if (!c) return res.status(404).json({ message: "Candidate not found." });
  const updated = Users.update(c._id, { isDisabled: !c.isDisabled });
  res.json({ id: updated._id, isDisabled: updated.isDisabled });
}

// ---------- The candidate's own panel ----------

// GET /api/my-assignments - what has been given to this candidate, and how it went.
function myAssignments(req, res) {
  const batches = Batches.find((b) => (b.candidateIds || []).includes(req.user._id));
  const seen = new Set();
  const items = [];
  for (const batch of batches) {
    for (const id of batch.assessmentIds || []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const assessment = Assessments.findById(id);
      if (!assessment || !assessment.isShareable) continue;
      const attempt = (assessment.attempts || []).find((a) => a.userId === req.user._id);
      items.push({
        assessmentId: assessment._id,
        topic: assessment.topic,
        slug: assessment.shareSlug,
        batch: batch.name,
        totalQuestions: (assessment.questions || []).length,
        durationMinutes: assessment.totalDurationMinutes || 0,
        schedule: assessment.schedule || { startsAt: null, endsAt: null },
        status: scheduleStatus(assessment.schedule),
        attempt: attempt ? { id: attempt._id, submittedAt: attempt.submittedAt, resultReady: isFinal(attempt) } : null,
      });
    }
  }
  res.json({ assignments: items });
}

module.exports = {
  listBatches, createBatch, getBatch, updateBatch, deleteBatch,
  addCandidates, removeCandidate, addAssessment, removeAssessment,
  listCandidates, createCandidate, createCandidates, resetCandidatePassword, toggleCandidate,
  myAssignments,
  batchResults,
  batchResultsCsv,
};
