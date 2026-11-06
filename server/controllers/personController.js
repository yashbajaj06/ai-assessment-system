/**
 * People: creating, listing, editing, deleting and re-passwording accounts,
 * within what utils/permissions.js allows the signed-in person to do.
 */
const validator = require("validator");
const { Users, Batches, Assessments } = require("../models");
const accounts = require("../services/accountService");
const emailService = require("../services/emailService");
const { roleOf } = require("../utils/roles");
const { rolesCreatableBy, canCreate, canManage } = require("../utils/permissions");

function publicPerson(u) {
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

const batchesOf = (user, id) =>
  Batches.find((b) => (b.candidateIds || []).includes(id) && (roleOf(user) !== "trainer" || b.trainerId === user._id)).map((b) => ({ id: b._id, name: b.name }));

// GET /api/people?search=&role=
function listPeople(req, res) {
  const q = String(req.query.search || "").trim().toLowerCase();
  const role = String(req.query.role || "");
  const rows = Users.find(
    (u) =>
      canManage(req.user, u) &&
      (!role || roleOf(u) === role) &&
      (!q || [u.name, u.email, u.candidateId].some((v) => String(v || "").toLowerCase().includes(q)))
  ).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ canCreate: rolesCreatableBy(req.user), people: rows.map((u) => ({ ...publicPerson(u), batches: batchesOf(req.user, u._id) })) });
}

function placeInBatch(actor, batchId, personId) {
  if (!batchId) return;
  const batch = Batches.findById(batchId);
  if (!batch || (roleOf(actor) === "trainer" && batch.trainerId !== actor._id)) return;
  const ids = new Set(batch.candidateIds || []);
  if (ids.size >= 500) return;
  ids.add(personId);
  Batches.update(batch._id, { candidateIds: [...ids] });
}

function batchProblem(actor, batchId, role) {
  if (!batchId) return null;
  const batch = Batches.findById(batchId);
  if (!batch || (roleOf(actor) === "trainer" && batch.trainerId !== actor._id)) return "Batch not found.";
  if ((batch.memberRole || "candidate") !== role) return "That batch is for a different kind of people.";
  return null;
}

// POST /api/people { name, email, role, password?, batchId? }
async function createPerson(req, res, next) {
  try {
    const { name, email, role = "candidate", password, batchId } = req.body || {};
    if (!canCreate(req.user, role)) return res.status(403).json({ message: "You can't create that kind of account." });
    const bad = batchProblem(req.user, batchId, role);
    if (bad) return res.status(bad === "Batch not found." ? 404 : 400).json({ message: bad });
    const made = await accounts.createAccount({ name, email, password, role, createdBy: req.user._id });
    if (made.error) return res.status(400).json({ message: made.error });
    placeInBatch(req.user, batchId, made.user._id);
    res.status(201).json({ person: publicPerson(made.user), password: made.password });
  } catch (err) {
    next(err);
  }
}

// POST /api/people/bulk { rows: [{name,email}], role, batchId? }
async function createPeople(req, res, next) {
  try {
    const { rows, role = "candidate", batchId, emailLogins } = req.body || {};
    if (!canCreate(req.user, role)) return res.status(403).json({ message: "You can't create that kind of account." });
    if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ message: "Add at least one person." });
    if (rows.length > 200) return res.status(400).json({ message: "Add up to 200 people at a time." });
    const bad = batchProblem(req.user, batchId, role);
    if (bad) return res.status(bad === "Batch not found." ? 404 : 400).json({ message: bad });
    const results = [];
    for (const row of rows) {
      const made = await accounts.createAccount({ name: row && row.name, email: row && row.email, role, createdBy: req.user._id });
      if (made.error) {
        results.push({ email: String((row && row.email) || ""), ok: false, message: made.error });
        continue;
      }
      placeInBatch(req.user, batchId, made.user._id);
      const entry = { email: made.user.email, name: made.user.name, candidateId: made.user.candidateId || "", ok: true, password: made.password, emailed: false };
      if (emailLogins === true && emailService.isConfigured()) {
        const sent = await emailService.sendLoginDetailsEmail({
          to: made.user.email,
          name: made.user.name,
          password: made.password,
          candidateId: entry.candidateId,
          loginUrl: `${process.env.CLIENT_URL || "http://localhost:5173"}/login`,
          by: req.user.name,
        });
        entry.emailed = !!(sent && sent.delivered);
      }
      results.push(entry);
    }
    res.status(201).json({ created: results.filter((r) => r.ok).length, results });
  } catch (err) {
    next(err);
  }
}

const target = (req) => {
  const u = Users.findById(req.params.id);
  return u && canManage(req.user, u) ? u : null;
};

// PATCH /api/people/:id { name?, email?, role? }
function updatePerson(req, res) {
  const u = target(req);
  if (!u) return res.status(404).json({ message: "Person not found." });
  const body = req.body || {};
  const updates = {};
  if (body.name !== undefined) {
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) return res.status(400).json({ message: "A name is required." });
    updates.name = name;
  }
  if (body.email !== undefined) {
    const email = String(body.email || "").trim().toLowerCase();
    if (!validator.isEmail(email)) return res.status(400).json({ message: "Please enter a valid email address." });
    if (email !== u.email && Users.findOne((x) => x.email === email)) return res.status(400).json({ message: "An account with this email already exists." });
    updates.email = email;
  }
  if (body.role !== undefined && body.role !== roleOf(u)) {
    if (!canCreate(req.user, body.role)) return res.status(403).json({ message: "You can't give that role." });
    updates.role = body.role;
    if (body.role === "candidate" && !u.candidateId) updates.candidateId = accounts.newCandidateId();
    updates.tokenVersion = (u.tokenVersion || 0) + 1;
  }
  if (updates.email && updates.email !== u.email) updates.tokenVersion = (u.tokenVersion || 0) + 1;
  res.json(publicPerson(Users.update(u._id, updates)));
}

// DELETE /api/people/:id - removes the account. Assessments they made are kept and passed to the person deleting.
function deletePerson(req, res) {
  const u = target(req);
  if (!u) return res.status(404).json({ message: "Person not found." });
  Assessments.find((a) => a.user === u._id).forEach((a) => Assessments.update(a._id, { user: req.user._id }));
  Batches.find((b) => b.trainerId === u._id).forEach((b) => Batches.update(b._id, { trainerId: req.user._id }));
  Batches.find((b) => (b.candidateIds || []).includes(u._id)).forEach((b) =>
    Batches.update(b._id, { candidateIds: b.candidateIds.filter((id) => id !== u._id) })
  );
  Users.remove(u._id);
  res.json({ message: "Deleted." });
}

// POST /api/people/:id/password { password? }
async function setPersonPassword(req, res, next) {
  try {
    const u = target(req);
    if (!u) return res.status(404).json({ message: "Person not found." });
    const done = await accounts.setPassword(u, req.body && req.body.password);
    if (done.error) return res.status(400).json({ message: done.error });
    res.json({ password: done.password });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/people/:id/toggle-disable
function togglePerson(req, res) {
  const u = target(req);
  if (!u) return res.status(404).json({ message: "Person not found." });
  const updated = Users.update(u._id, { isDisabled: !u.isDisabled, tokenVersion: (u.tokenVersion || 0) + 1 });
  res.json({ id: updated._id, isDisabled: updated.isDisabled });
}

module.exports = { listPeople, createPerson, createPeople, updatePerson, deletePerson, setPersonPassword, togglePerson, publicPerson };
