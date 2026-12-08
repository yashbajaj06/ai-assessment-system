const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const { Users, Assessments } = require("../models");

async function captcha() {
  const r = await request(app).get("/api/auth/captcha");
  const m = r.body.question.match(/(\d+) ([+-]) (\d+)/);
  const a = Number(m[1]);
  const b = Number(m[3]);
  return { captchaId: r.body.captchaId, captchaAnswer: String(m[2] === "+" ? a + b : a - b) };
}
async function login(email, password) {
  return request(app).post("/api/auth/login").send({ ...(await captcha()), email, password });
}

async function newCandidate(trainer, tag) {
  const res = await request(app)
    .post("/api/people")
    .set(auth(trainer.token))
    .send({ name: "Cand " + tag, email: `cand-${tag}-${Date.now()}@example.com`, role: "candidate" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

test("a candidate can log in with the Candidate ID and the given password, or with the email", async () => {
  const trainer = makeUser("trainer");
  const made = await newCandidate(trainer, "a");
  const id = made.person.candidateId;
  assert.match(id, /^CAN-/);
  const byId = await login(id, made.password);
  assert.equal(byId.status, 200, JSON.stringify(byId.body));
  assert.equal(byId.body.user.role, "candidate");
  assert.equal((await login(id.toLowerCase(), made.password)).status, 200);
  assert.equal((await login(" " + made.person.email.toUpperCase() + " ", made.password)).status, 200);
  assert.equal((await login(id, " " + made.password + " ")).status, 200);
  assert.equal((await login(id, "wrong-password-1")).status, 401);
  assert.equal((await login("CAN-NOSUCH", made.password)).status, 401);
});

test("passwords are stored only as bcrypt hashes and never come back from a list", async () => {
  const trainer = makeUser("trainer");
  const made = await newCandidate(trainer, "b");
  const stored = Users.findById(made.person._id || made.person.id);
  assert.match(stored.password, /^\$2[aby]\$/);
  assert.notEqual(stored.password, made.password);
  const list = await request(app).get("/api/people").set(auth(trainer.token));
  assert.equal(list.status, 200);
  assert.equal(JSON.stringify(list.body).includes(made.password), false);
  assert.equal(JSON.stringify(list.body).includes("$2"), false);
});

test("a person with a password set by someone else is asked to change it, and can after login", async () => {
  const trainer = makeUser("trainer");
  const made = await newCandidate(trainer, "c");
  const first = await login(made.person.candidateId, made.password);
  assert.equal(first.body.user.mustChangePassword, true);
  const t = first.body.token;

  const same = await request(app).patch("/api/auth/me/password").set(auth(t)).send({ currentPassword: made.password, newPassword: made.password });
  assert.equal(same.status, 400);
  const short = await request(app).patch("/api/auth/me/password").set(auth(t)).send({ currentPassword: made.password, newPassword: "short" });
  assert.equal(short.status, 400);
  const bad = await request(app).patch("/api/auth/me/password").set(auth(t)).send({ currentPassword: "nope-nope-1", newPassword: "brand-new-pass-1" });
  assert.equal(bad.status, 401);

  const ok = await request(app).patch("/api/auth/me/password").set(auth(t)).send({ currentPassword: made.password, newPassword: "brand-new-pass-1" });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.user.mustChangePassword, false);
  assert.equal((await login(made.person.candidateId, made.password)).status, 401);
  const again = await login(made.person.candidateId, "brand-new-pass-1");
  assert.equal(again.status, 200);
  assert.equal(again.body.user.mustChangePassword, false);

  const reset = await request(app).post(`/api/people/${made.person._id || made.person.id}/password`).set(auth(trainer.token)).send({});
  assert.equal(reset.status, 200);
  assert.equal((await login(made.person.candidateId, reset.body.password)).body.user.mustChangePassword, true);
});

// ---------- manual checking before the result is final ----------
async function paperWithWritten() {
  const owner = makeUser("trainer");
  const save = await request(app)
    .post("/api/assessments/save")
    .set(auth(owner.token))
    .send({
      assessment: samplePayload({
        topic: "Manual",
        questions: [
          { text: "Pick B", type: "mcq", options: ["A", "B"], correctAnswer: "B", marks: 2, section: "S" },
          { text: "Explain", type: "short", options: [], correctAnswer: "model", marks: 4, section: "S" },
        ],
        totalQuestions: 2,
        totalDurationMinutes: 10,
        negativeMarking: { enabled: false, value: 0 },
      }),
    });
  const id = save.body.assessmentId;
  const shared = await request(app).post(`/api/assessments/${id}/share`).set(auth(owner.token)).send({});
  const slug = shared.body.shareSlug;
  const s = await request(app).post(`/api/assessments/shared/${slug}/start`).send({});
  const idOf = (t) => s.body.assessment.questions.find((q) => q.text === t)._id;
  const sub = await request(app)
    .post(`/api/assessments/shared/${slug}/submit`)
    .send({
      respondentName: "Stu",
      attemptToken: s.body.attemptToken,
      answers: [
        { questionId: idOf("Pick B"), answer: "B" },
        { questionId: idOf("Explain"), answer: "my answer" },
      ],
    });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  return { owner, id, slug, idOf, attemptId: sub.body.receipt.split(".")[1], receipt: sub.body.receipt };
}

test("the teacher can change marks, comment on answers and write a remark; the student sees them only after finalizing", async () => {
  const c = await paperWithWritten();
  const base = `/api/assessments/${c.id}/attempts/${c.attemptId}`;

  const long = "x".repeat(1500);
  const graded = await request(app)
    .patch(`${base}/grade`)
    .set(auth(c.owner.token))
    .send({ marks: { [c.idOf("Explain")]: 3, [c.idOf("Pick B")]: 1 }, feedback: { [c.idOf("Explain")]: "  Good, but name the base case. ", [c.idOf("Pick B")]: long }, remark: " Keep it up " });
  assert.equal(graded.status, 200, JSON.stringify(graded.body));
  const explain = graded.body.questions.find((q) => q.text === "Explain");
  assert.equal(explain.feedback, "Good, but name the base case.");
  assert.equal(explain.awarded, 3);
  assert.equal(graded.body.questions.find((q) => q.text === "Pick B").feedback.length, 1000);
  assert.equal(graded.body.attempt.remark, "Keep it up");
  assert.equal(graded.body.attempt.score, 4);

  // Hidden from the student while it is not finalized.
  const before = await request(app).get(`/api/assessments/shared/${c.slug}/result/${c.attemptId}`);
  assert.equal(JSON.stringify(before.body).includes("name the base case"), false);
  assert.equal(JSON.stringify(before.body).includes("Keep it up"), false);

  assert.equal((await request(app).post(`${base}/finalize`).set(auth(c.owner.token)).send({})).status, 200);
  const after = await request(app).get(`/api/assessments/shared/${c.slug}/result/${c.attemptId}`);
  assert.equal(after.status, 200, JSON.stringify(after.body));
  assert.equal(after.body.remark, "Keep it up");
  assert.equal(after.body.review.find((r) => r.text === "Explain").feedback, "Good, but name the base case.");

  // A comment can be edited again and cleared.
  const cleared = await request(app).patch(`${base}/grade`).set(auth(c.owner.token)).send({ feedback: { [c.idOf("Explain")]: "" }, remark: "" });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.questions.find((q) => q.text === "Explain").feedback, "");
  assert.equal(cleared.body.attempt.remark, "");
});

test("feedback for a question outside the paper is refused, and another teacher cannot grade", async () => {
  const c = await paperWithWritten();
  const base = `/api/assessments/${c.id}/attempts/${c.attemptId}/grade`;
  assert.equal((await request(app).patch(base).set(auth(c.owner.token)).send({ feedback: { nope: "hi" } })).status, 400);
  const other = makeUser("trainer");
  assert.equal((await request(app).patch(base).set(auth(other.token)).send({ feedback: {} })).status, 404);
});

test("the change-password box is shown only until it is closed or answered", async () => {
  const trainer = makeUser("trainer");
  const made = await newCandidate(trainer, "d");
  const t = (await login(made.person.candidateId, made.password)).body.token;
  assert.equal((await request(app).get("/api/auth/me").set(auth(t))).body.mustChangePassword, true);
  const seen = await request(app).post("/api/auth/me/password-prompt-seen").set(auth(t));
  assert.equal(seen.status, 200);
  assert.equal((await request(app).get("/api/auth/me").set(auth(t))).body.mustChangePassword, false);
  assert.equal((await login(made.person.candidateId, made.password)).body.user.mustChangePassword, false);
  const own = makeUser("trainer");
  assert.equal((await request(app).get("/api/auth/me").set(auth(own.token))).body.mustChangePassword, false);
});
