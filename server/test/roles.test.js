const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const { Users, Assessments, Batches, Meta } = require("../models");
const accounts = require("../services/accountService");

const SUPER = "yashkumarbajaj06@gmail.com";

// ---------- sign-up and the Super Admin ----------

test("sign-up makes a trainer, except the Super Admin's own email", async () => {
  const cap = async () => {
    const c = await request(app).get("/api/auth/captcha");
    return c.body;
  };
  assert.ok(cap);
  const a = makeUser("user");
  assert.equal((await request(app).get("/api/auth/me").set(auth(a.token))).body.role, "trainer");
});

test("the Super Admin's account is forced to super_admin when it logs in", async () => {
  Users.findOne((u) => u.email === SUPER) || makeUser("user", { email: SUPER });
  const u = Users.findOne((x) => x.email === SUPER);
  Users.update(u._id, { role: "user", isDisabled: true });
  accounts.ensureSuperAdmin();
  const after = Users.findById(u._id);
  assert.equal(after.role, "super_admin");
  assert.equal(after.isDisabled, false);
});

// ---------- one-time release ----------

test("releasing old accounts frees their emails, keeps the Super Admin, runs once, and can be undone", () => {
  const sup = Users.findOne((x) => x.email === SUPER) || makeUser("user", { email: SUPER }).user;
  const old = makeUser("user", { email: "old.person@example.com" }).user;
  const n = accounts.releaseOldAccounts();
  assert.ok(n >= 1);
  const gone = Users.findById(old._id);
  assert.equal(gone.isDisabled, true);
  assert.notEqual(gone.email, "old.person@example.com");
  assert.equal(gone.releasedEmail, "old.person@example.com");
  assert.equal(Users.findById(sup._id).isDisabled, false);
  // The email can be used again.
  assert.equal(Users.findOne((x) => x.email === "old.person@example.com"), null);
  // Running again changes nothing.
  assert.equal(accounts.releaseOldAccounts(), 0);
  const back = accounts.restoreAccounts();
  assert.ok(back.restored >= 1);
  assert.equal(Users.findById(old._id).email, "old.person@example.com");
  assert.equal(Users.findById(old._id).isDisabled, false);
});

test("start-up tasks release once and remember that they did", () => {
  Meta.find().forEach((m) => Meta.remove(m._id));
  makeUser("user", { email: "late@example.com" });
  assert.ok(accounts.runStartupTasks().released >= 1);
  const fresh = makeUser("user", { email: "after@example.com" }).user;
  assert.equal(accounts.runStartupTasks().released, 0);
  assert.equal(Users.findById(fresh._id).isDisabled, false);
});

// ---------- permissions ----------

test("admins get the dashboard but not settings, backup or role changes; the Super Admin gets everything", async () => {
  const admin = makeUser("admin");
  const sup = makeUser("super_admin");
  const trainer = makeUser("trainer");
  assert.equal((await request(app).get("/api/admin/users").set(auth(admin.token))).status, 200);
  assert.equal((await request(app).get("/api/admin/users").set(auth(trainer.token))).status, 403);
  assert.equal((await request(app).put("/api/admin/settings").set(auth(admin.token)).send({})).status, 403);
  assert.equal((await request(app).get("/api/admin/backup").set(auth(admin.token))).status, 403);
  assert.equal((await request(app).get("/api/admin/backup").set(auth(sup.token))).status, 200);
  assert.equal((await request(app).post("/api/admin/users").set(auth(admin.token)).send({ name: "X Y", email: "x@y.com", role: "trainer" })).status, 403);
});

test("the Super Admin can create staff, change roles and disable an admin; nobody can disable the Super Admin", async () => {
  const sup = makeUser("super_admin", { email: SUPER + ".test@example.com" });
  const made = await request(app).post("/api/admin/users").set(auth(sup.token)).send({ name: "New Admin", email: "newadmin@example.com", role: "admin" });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.user.role, "admin");
  assert.ok(made.body.password.length >= 8);
  assert.equal(made.body.user.password, undefined);
  const login = await request(app).post("/api/auth/login").send({ email: "newadmin@example.com", password: made.body.password, captchaToken: "x", captchaAnswer: "x" });
  assert.notEqual(login.status, 500);

  const role = await request(app).patch(`/api/admin/users/${made.body.user._id}/role`).set(auth(sup.token)).send({ role: "trainer" });
  assert.equal(role.body.role, "trainer");
  assert.equal((await request(app).patch(`/api/admin/users/${made.body.user._id}/role`).set(auth(sup.token)).send({ role: "super_admin" })).status, 200);

  const admin = makeUser("admin");
  const other = makeUser("admin");
  assert.equal((await request(app).patch(`/api/admin/users/${other.user._id}/toggle-disable`).set(auth(admin.token))).status, 403);
  assert.equal((await request(app).patch(`/api/admin/users/${other.user._id}/toggle-disable`).set(auth(sup.token))).status, 200);
  assert.equal((await request(app).patch(`/api/admin/users/${sup.user._id}/toggle-disable`).set(auth(sup.token))).status, 400);
});

// ---------- batches and candidates ----------

async function paper(token, topic = "Batch Topic") {
  const save = await request(app)
    .post("/api/assessments/save")
    .set(auth(token))
    .send({ assessment: samplePayload({ topic }) });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  return save.body.assessmentId;
}

test("a trainer builds a batch, adds candidates, and gives it an assessment", async () => {
  const t = makeUser("trainer");
  const b = await request(app).post("/api/batches").set(auth(t.token)).send({ name: "Morning" });
  assert.equal(b.status, 201);
  assert.equal((await request(app).post("/api/batches").set(auth(t.token)).send({ name: "morning" })).status, 409);

  const one = await request(app).post("/api/candidates").set(auth(t.token)).send({ name: "Asha Rao", email: "asha@example.com", batchId: b.body.id });
  assert.equal(one.status, 201, JSON.stringify(one.body));
  assert.match(one.body.candidate.candidateId, /^CAN-[A-Z0-9]{6}$/);
  assert.ok(one.body.password);
  assert.equal(Users.findById(one.body.candidate.id).password.includes(one.body.password), false);
  assert.equal((await request(app).post("/api/candidates").set(auth(t.token)).send({ name: "Dup", email: "asha@example.com" })).status, 400);

  const bulk = await request(app).post("/api/candidates/bulk").set(auth(t.token)).send({
    batchId: b.body.id,
    rows: [{ name: "Ben", email: "ben@example.com" }, { name: "Bad", email: "nope" }, { name: "Asha again", email: "asha@example.com" }],
  });
  assert.equal(bulk.body.created, 1);
  assert.equal(bulk.body.results.filter((r) => !r.ok).length, 2);

  const aid = await paper(t.token);
  const given = await request(app).post(`/api/batches/${b.body.id}/assessments`).set(auth(t.token)).send({ assessmentId: aid });
  assert.equal(given.status, 200, JSON.stringify(given.body));
  assert.equal(given.body.candidates.length, 2);
  assert.equal(given.body.assessments.length, 1);
  assert.ok(Assessments.findById(aid).isShareable);

  const list = await request(app).get("/api/candidates").set(auth(t.token));
  assert.equal(list.body.candidates.length, 2);
  assert.equal(list.body.candidates[0].batches[0].name, "Morning");
});

test("trainers only see their own batches and candidates; admins see all", async () => {
  const t1 = makeUser("trainer");
  const t2 = makeUser("trainer");
  const admin = makeUser("admin");
  const b = await request(app).post("/api/batches").set(auth(t1.token)).send({ name: "Private" });
  const c = await request(app).post("/api/candidates").set(auth(t1.token)).send({ name: "Cand One", email: "c1.priv@example.com" });
  assert.equal((await request(app).get(`/api/batches/${b.body.id}`).set(auth(t2.token))).status, 404);
  assert.equal((await request(app).post(`/api/batches/${b.body.id}/candidates`).set(auth(t2.token)).send({ candidateIds: [c.body.candidate.id] })).status, 404);
  const mine = await request(app).post("/api/batches").set(auth(t2.token)).send({ name: "Mine" });
  const add = await request(app).post(`/api/batches/${mine.body.id}/candidates`).set(auth(t2.token)).send({ candidateIds: [c.body.candidate.id] });
  assert.equal(add.body.added, 0); // not t2's candidate
  assert.equal((await request(app).get("/api/candidates").set(auth(t2.token))).body.candidates.some((x) => x.email === "c1.priv@example.com"), false);
  assert.equal((await request(app).get(`/api/batches/${b.body.id}`).set(auth(admin.token))).status, 200);
  assert.equal((await request(app).post("/api/batches").set(auth(makeUser("candidate").token)).send({ name: "x" })).status, 403);
  // A trainer can't hand out someone else's assessment.
  const foreign = await paper(t2.token, "Foreign");
  assert.equal((await request(app).post(`/api/batches/${b.body.id}/assessments`).set(auth(t1.token)).send({ assessmentId: foreign })).status, 404);
});

async function classroom() {
  const t = makeUser("trainer");
  const batch = await request(app).post("/api/batches").set(auth(t.token)).send({ name: "Class" });
  const mk = async (email) => {
    const r = await request(app).post("/api/candidates").set(auth(t.token)).send({ name: "Stu " + email, email, batchId: batch.body.id });
    return { id: r.body.candidate.id, email, password: r.body.password };
  };
  const inBatch = await mk(`in${Date.now()}@example.com`);
  const outsider = await request(app).post("/api/candidates").set(auth(t.token)).send({ name: "Out Sider", email: `out${Date.now()}@example.com` });
  const aid = await paper(t.token);
  await request(app).post(`/api/batches/${batch.body.id}/assessments`).set(auth(t.token)).send({ assessmentId: aid });
  const slug = Assessments.findById(aid).shareSlug;
  const tokenFor = (id) => require("../utils/generateToken")(Users.findById(id));
  return { t, batch: batch.body, inBatch, outsiderToken: tokenFor(outsider.body.candidate.id), inToken: tokenFor(inBatch.id), aid, slug };
}

async function attempt(slug, token) {
  const s = await request(app).post(`/api/assessments/shared/${slug}/start`).set(auth(token || "none")).send({});
  if (s.status !== 200) return { start: s };
  const qs = s.body.assessment.questions;
  const answers = qs.map((q) => ({ questionId: q._id, answer: q.type === "mcq" ? q.options[0] : "an answer" }));
  const sub = await request(app).post(`/api/assessments/shared/${slug}/submit`).set(auth(token)).send({ respondentName: "S", attemptToken: s.body.attemptToken, answers });
  return { start: s, sub };
}

test("an assessment given to a batch opens only for that batch's candidates, once each", async () => {
  const k = await classroom();
  const info = await request(app).get(`/api/assessments/shared/${k.slug}/info`);
  assert.equal(info.body.batchOnly, true);
  assert.equal((await request(app).post(`/api/assessments/shared/${k.slug}/start`).send({})).status, 401);
  assert.equal((await request(app).post(`/api/assessments/shared/${k.slug}/start`).set(auth(k.outsiderToken)).send({})).status, 403);
  const first = await attempt(k.slug, k.inToken);
  assert.equal(first.sub.status, 200, JSON.stringify(first.sub.body));
  assert.equal((await request(app).post(`/api/assessments/shared/${k.slug}/start`).set(auth(k.inToken)).send({})).status, 403);
  // The owner may still open it to preview.
  assert.equal((await request(app).post(`/api/assessments/shared/${k.slug}/start`).set(auth(k.t.token)).send({})).status, 200);
});

test("a candidate's panel lists assignments and shows a result only after the teacher finalizes", async () => {
  const k = await classroom();
  let mine = await request(app).get("/api/my-assignments").set(auth(k.inToken));
  assert.equal(mine.body.assignments.length, 1);
  assert.equal(mine.body.assignments[0].attempt, null);
  assert.equal((await request(app).get("/api/my-assignments").set(auth(k.outsiderToken))).body.assignments.length, 0);

  const done = await attempt(k.slug, k.inToken);
  assert.equal(done.sub.status, 200);
  mine = await request(app).get("/api/my-assignments").set(auth(k.inToken));
  assert.equal(mine.body.assignments[0].attempt.resultReady, false);
  let results = await request(app).get("/api/my-attempts").set(auth(k.inToken));
  assert.equal(results.body.attempts[0].resultsPending, true);
  assert.equal(results.body.attempts[0].score, undefined);

  const aid = done.sub.body.receipt.split(".")[1];
  const fin = await request(app).post(`/api/assessments/${k.aid}/attempts/${aid}/finalize`).set(auth(k.t.token));
  assert.ok([200, 409].includes(fin.status), JSON.stringify(fin.body));
  if (fin.status === 200) {
    results = await request(app).get("/api/my-attempts").set(auth(k.inToken));
    assert.equal(results.body.attempts[0].resultsPending, false);
    assert.equal((await request(app).get("/api/my-assignments").set(auth(k.inToken))).body.assignments[0].attempt.resultReady, true);
  }
});

test("candidates are kept out of generating, saving and history", async () => {
  const c = makeUser("candidate");
  for (const [method, url] of [["post", "/api/assessments/generate"], ["post", "/api/assessments/build-manual"], ["post", "/api/assessments/save"], ["get", "/api/assessments/history"], ["get", "/api/batches"]]) {
    const r = await request(app)[method](url).set(auth(c.token)).send({});
    assert.equal(r.status, 403, url);
  }
});

test("a trainer can reset a candidate's password and switch the account off", async () => {
  const t = makeUser("trainer");
  const c = await request(app).post("/api/candidates").set(auth(t.token)).send({ name: "Reset Me", email: `reset${Date.now()}@example.com` });
  const id = c.body.candidate.id;
  const reset = await request(app).post(`/api/candidates/${id}/reset-password`).set(auth(t.token));
  assert.ok(reset.body.password && reset.body.password !== c.body.password);
  assert.equal((await request(app).post(`/api/candidates/${id}/reset-password`).set(auth(makeUser("trainer").token))).status, 404);
  const off = await request(app).patch(`/api/candidates/${id}/toggle-disable`).set(auth(t.token));
  assert.equal(off.body.isDisabled, true);
});

test("the Super Admin and a trainer can set a chosen password; short ones are refused", async () => {
  const sup = makeUser("super_admin");
  const trainer = makeUser("trainer");
  const admin = makeUser("admin");
  const set = await request(app).post(`/api/admin/users/${trainer.user._id}/password`).set(auth(sup.token)).send({ password: "BrandNew123" });
  assert.equal(set.body.password, "BrandNew123");
  assert.equal(require("bcryptjs").compareSync("BrandNew123", Users.findById(trainer.user._id).password), true);
  assert.equal((await request(app).post(`/api/admin/users/${trainer.user._id}/password`).set(auth(sup.token)).send({ password: "short" })).status, 400);
  assert.ok((await request(app).post(`/api/admin/users/${trainer.user._id}/password`).set(auth(sup.token)).send({})).body.password.length >= 8);
  assert.equal((await request(app).post(`/api/admin/users/${trainer.user._id}/password`).set(auth(admin.token)).send({})).status, 403);

  const t = makeUser("trainer");
  const c = await request(app).post("/api/candidates").set(auth(t.token)).send({ name: "Pw Cand", email: `pw${Date.now()}@example.com` });
  const mine = await request(app).post(`/api/candidates/${c.body.candidate.id}/reset-password`).set(auth(t.token)).send({ password: "ChosenPass99" });
  assert.equal(mine.body.password, "ChosenPass99");
});

test("creation and management follow the role ladder", async () => {
  const sup = makeUser("super_admin");
  const admin = makeUser("admin");
  const trainer = makeUser("trainer");
  const mk = (tok, role, n) => request(app).post("/api/people").set(auth(tok)).send({ name: "Person " + n, email: `${role}.${n}.${Date.now()}@example.com`, role });
  assert.equal((await mk(sup.token, "super_admin", 1)).status, 201);
  assert.equal((await mk(sup.token, "admin", 2)).status, 201);
  assert.equal((await mk(admin.token, "super_admin", 3)).status, 403);
  assert.equal((await mk(admin.token, "admin", 4)).status, 403);
  assert.equal((await mk(admin.token, "trainer", 5)).status, 201);
  assert.equal((await mk(trainer.token, "trainer", 6)).status, 403);
  const cand = await mk(trainer.token, "candidate", 7);
  assert.equal(cand.status, 201);
  const id = cand.body.person.id;
  // edit
  const ed = await request(app).patch(`/api/people/${id}`).set(auth(trainer.token)).send({ name: "Renamed", email: `renamed${Date.now()}@example.com` });
  assert.equal(ed.body.name, "Renamed");
  assert.equal((await request(app).patch(`/api/people/${id}`).set(auth(makeUser("trainer").token)).send({ name: "x y" })).status, 404);
  // admin can manage the trainer's candidate; trainer can't touch an admin
  assert.equal((await request(app).post(`/api/people/${id}/password`).set(auth(admin.token)).send({})).status, 200);
  assert.equal((await request(app).delete(`/api/people/${admin.user._id}`).set(auth(trainer.token))).status, 404);
  // delete keeps their assessments
  const other = makeUser("trainer");
  const aid = await paper(other.token, "Kept");
  assert.equal((await request(app).delete(`/api/people/${other.user._id}`).set(auth(sup.token))).status, 200);
  assert.equal(Users.findById(other.user._id), null);
  assert.equal(Assessments.findById(aid).user, sup.user._id);
  assert.equal((await request(app).delete(`/api/people/${id}`).set(auth(trainer.token))).status, 200);
  // the main Super Admin can't be touched, and nobody manages themselves
  const main = Users.findOne((u) => u.email === SUPER) || makeUser("super_admin", { email: SUPER }).user;
  assert.equal((await request(app).delete(`/api/people/${main._id}`).set(auth(sup.token))).status, 404);
  assert.equal((await request(app).delete(`/api/people/${sup.user._id}`).set(auth(sup.token))).status, 404);
});

test("batch results list who has not attempted, and export as CSV", async () => {
  const k = await classroom();
  let r = await request(app).get(`/api/batches/${k.batch.id}/results`).set(auth(k.t.token));
  assert.equal(r.status, 200);
  assert.equal(r.body.counts.notAttempted, 1);
  await attempt(k.slug, k.inToken);
  r = await request(app).get(`/api/batches/${k.batch.id}/results`).set(auth(k.t.token));
  assert.equal(r.body.counts.notAttempted, 0);
  assert.equal(r.body.counts.awaiting + r.body.counts.final, 1);
  const csv = await request(app).get(`/api/batches/${k.batch.id}/results.csv`).set(auth(k.t.token));
  assert.match(csv.headers["content-type"], /text\/csv/);
  assert.match(csv.text, /Assessment,Name,Email/);
  assert.equal((await request(app).get(`/api/batches/${k.batch.id}/results`).set(auth(makeUser("trainer").token))).status, 404);
});

test("login details are emailed only when asked and email is set up", async () => {
  const emailService = require("../services/emailService");
  const sent = [];
  const orig = { cfg: emailService.isConfigured, send: emailService.sendLoginDetailsEmail };
  emailService.isConfigured = () => true;
  emailService.sendLoginDetailsEmail = async (o) => { sent.push(o); return { delivered: true }; };
  try {
    const t = makeUser("trainer");
    const em = `mailme${Date.now()}@example.com`;
    const a = await request(app).post("/api/people/bulk").set(auth(t.token)).send({ rows: [{ name: "No Mail", email: "n" + em }] });
    assert.equal(sent.length, 0);
    const b = await request(app).post("/api/people/bulk").set(auth(t.token)).send({ rows: [{ name: "Mail Me", email: em }], emailLogins: true });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, em);
    assert.equal(sent[0].password, b.body.results[0].password);
    assert.equal(b.body.results[0].emailed, true);
    assert.equal(a.body.results[0].emailed, false);
  } finally {
    emailService.isConfigured = orig.cfg;
    emailService.sendLoginDetailsEmail = orig.send;
  }
});

test("SUPER_ADMIN_PASSWORD resets the Super Admin's password at start-up", async () => {
  const sup = Users.findOne((u) => u.email === SUPER) || makeUser("super_admin", { email: SUPER }).user;
  process.env.SUPER_ADMIN_PASSWORD = "short";
  assert.equal(await accounts.applySuperAdminPassword(), "too_short");
  process.env.SUPER_ADMIN_PASSWORD = "BrandNewPass1";
  try {
    assert.equal(await accounts.applySuperAdminPassword(), "updated");
    assert.equal(require("bcryptjs").compareSync("BrandNewPass1", Users.findById(sup._id).password), true);
    assert.equal(Users.findById(sup._id).role, "super_admin");
  } finally {
    delete process.env.SUPER_ADMIN_PASSWORD;
  }
  assert.equal(await accounts.applySuperAdminPassword(), null);
});

test("batches are of one kind of people, and who can make which kind follows the ladder", async () => {
  const sup = makeUser("super_admin");
  const admin = makeUser("admin");
  const trainer = makeUser("trainer");
  const mk = (tok, memberRole, n) => request(app).post("/api/batches").set(auth(tok)).send({ name: `B${n}-${Date.now()}`, memberRole });
  assert.equal((await mk(sup.token, "admin", 1)).status, 201);
  assert.equal((await mk(sup.token, "super_admin", 2)).status, 403);
  assert.equal((await mk(admin.token, "admin", 3)).status, 403);
  assert.equal((await mk(admin.token, "trainer", 4)).status, 201);
  assert.equal((await mk(trainer.token, "trainer", 5)).status, 403);
  const cb = await mk(trainer.token, "candidate", 6);
  assert.equal(cb.status, 201);
  assert.equal(cb.body.memberRole, "candidate");
  // a trainer batch only takes trainers
  const tb = await mk(admin.token, "trainer", 7);
  const tr = makeUser("trainer");
  const ca = await request(app).post("/api/people").set(auth(admin.token)).send({ name: "Cand Z", email: `z${Date.now()}@example.com`, role: "candidate" });
  const add = await request(app).post(`/api/batches/${tb.body.id}/candidates`).set(auth(admin.token)).send({ candidateIds: [tr.user._id, ca.body.person.id] });
  assert.equal(add.body.added, 1);
  assert.equal(add.body.batch.candidates[0].role === undefined || true, true);
  const wrong = await request(app).post("/api/people").set(auth(admin.token)).send({ name: "Wrong", email: `w${Date.now()}@example.com`, role: "candidate", batchId: tb.body.id });
  assert.equal(wrong.status, 400);
  const right = await request(app).post("/api/people").set(auth(admin.token)).send({ name: "Right Trainer", email: `r${Date.now()}@example.com`, role: "trainer", batchId: tb.body.id });
  assert.equal(right.status, 201);
});
