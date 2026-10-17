const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const { Assessments } = require("../models");

// A student gets no marks when they submit. The teacher reviews the paper,
// can change marks, and only then publishes ("finalizes") the result.

const questions = () => [
  { text: "Pick B", type: "mcq", options: ["A", "B", "C"], correctAnswer: "B", marks: 2, section: "S" },
  { text: "Explain recursion", type: "short", options: [], correctAnswer: "calls itself", marks: 4, section: "S" },
];

async function setup(share = {}) {
  const { token } = makeUser();
  const save = await request(app)
    .post("/api/assessments/save")
    .set(auth(token))
    .send({ assessment: samplePayload({ topic: "Finalize Topic", questions: questions(), totalQuestions: 2, totalDurationMinutes: 20 }) });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  const id = save.body.assessmentId;
  const shared = await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send(share);
  return { token, id, slug: shared.body.shareSlug };
}

// Answers the MCQ correctly and the written question with some text.
async function take(slug, { bearer, email = "", written = true, mcq = "B" } = {}) {
  const s = await request(app).post(`/api/assessments/shared/${slug}/start`).send({ respondentEmail: email });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const qs = s.body.assessment.questions;
  const answers = [{ questionId: qs.find((q) => q.text === "Pick B")._id, answer: mcq }];
  if (written) answers.push({ questionId: qs.find((q) => q.text === "Explain recursion")._id, answer: "it calls itself" });
  let r = request(app).post(`/api/assessments/shared/${slug}/submit`);
  if (bearer) r = r.set(auth(bearer));
  const res = await r.send({ respondentName: "Stu", respondentEmail: email, attemptToken: s.body.attemptToken, answers });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res;
}

const aidOf = (res) => res.body.receipt.split(".")[1];
const base = (ctx, res) => `/api/assessments/${ctx.id}/attempts/${aidOf(res)}`;
const detail = (ctx, res) => request(app).get(base(ctx, res)).set(auth(ctx.token));
const grade = (ctx, res, marks) => request(app).patch(`${base(ctx, res)}/grade`).set(auth(ctx.token)).send({ marks });
const finalize = (ctx, res) => request(app).post(`${base(ctx, res)}/finalize`).set(auth(ctx.token));
const result = (ctx, res) => request(app).get(`/api/assessments/shared/${ctx.slug}/result/${aidOf(res)}`);
const idOfQuestion = async (ctx, res, text) => (await detail(ctx, res)).body.questions.find((q) => q.text === text).questionId;

test("submitting gives the student a receipt and nothing about their marks", async () => {
  const ctx = await setup({ showLeaderboard: true });
  const res = await take(ctx.slug);
  assert.equal(res.body.submitted, true);
  assert.equal(res.body.resultsPending, true);
  assert.match(res.body.receipt, new RegExp(`^${ctx.slug}\\.[A-Za-z0-9_-]{16}$`));
  for (const key of ["score", "totalMarks", "percentage", "review", "marksheetToken", "pendingCount"]) {
    assert.equal(key in res.body, false, key);
  }
});

test("until it is finalized the student's result lookup says pending and shows no marks", async () => {
  const ctx = await setup();
  const res = await take(ctx.slug);
  const out = await result(ctx, res);
  assert.equal(out.status, 200);
  assert.equal(out.body.status, "pending");
  for (const key of ["score", "totalMarks", "percentage", "review", "marksheetToken"]) assert.equal(key in out.body, false, key);

  assert.equal((await request(app).get(`/api/assessments/shared/${ctx.slug}/result/not-a-real-receipt`)).status, 404);
  // a receipt only works with its own assessment
  const other = await setup();
  assert.equal((await request(app).get(`/api/assessments/shared/${other.slug}/result/${aidOf(res)}`)).status, 404);
});

test("a result can't be finalized while a written answer is still ungraded", async () => {
  const ctx = await setup();
  const res = await take(ctx.slug);
  const f = await finalize(ctx, res);
  assert.equal(f.status, 409);
  assert.match(f.body.message, /Grade the 1 written answer/);
  assert.equal((await result(ctx, res)).body.status, "pending");
});

test("after grading and finalizing, the student can read their result", async () => {
  const ctx = await setup();
  const res = await take(ctx.slug);
  const written = await idOfQuestion(ctx, res, "Explain recursion");
  assert.equal((await grade(ctx, res, { [written]: 3 })).status, 200);
  // graded but not finalized: still hidden
  assert.equal((await result(ctx, res)).body.status, "pending");

  const f = await finalize(ctx, res);
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.equal(f.body.attempt.finalized, true);

  const out = await result(ctx, res);
  assert.equal(out.body.status, "final");
  assert.equal(out.body.score, 5);
  assert.equal(out.body.totalMarks, 6);
  assert.equal(out.body.review.length, 2);
  assert.ok(out.body.marksheetToken);
});

test("the teacher can change an automatic mark before finalizing, and undo it", async () => {
  const ctx = await setup();
  const res = await take(ctx.slug, { written: false, mcq: "A" }); // wrong answer, written left blank
  const mcq = await idOfQuestion(ctx, res, "Pick B");
  assert.equal((await detail(ctx, res)).body.attempt.score, 0);

  const g = await grade(ctx, res, { [mcq]: 2 });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.equal(g.body.attempt.score, 2);
  assert.equal(g.body.questions.find((q) => q.questionId === mcq).overridden, true);
  assert.equal((await grade(ctx, res, { [mcq]: 99 })).status, 400);

  assert.equal((await finalize(ctx, res)).status, 200);
  const out = await result(ctx, res);
  assert.equal(out.body.score, 2);
  assert.equal(out.body.percentage, 33.3);

  // blank puts the automatic mark back
  const back = await grade(ctx, res, { [mcq]: null });
  assert.equal(back.body.attempt.score, 0);
  assert.equal(back.body.questions.find((q) => q.questionId === mcq).overridden, false);
});

test("a teacher can take a published result back; the student loses sight of it again", async () => {
  const ctx = await setup();
  const res = await take(ctx.slug, { written: false });
  assert.equal((await finalize(ctx, res)).status, 200);
  assert.equal((await result(ctx, res)).body.status, "final");

  const u = await request(app).post(`${base(ctx, res)}/unfinalize`).set(auth(ctx.token));
  assert.equal(u.status, 200);
  assert.equal(u.body.attempt.finalized, false);
  const out = await result(ctx, res);
  assert.equal(out.body.status, "pending");
  assert.equal("score" in out.body, false);
});

test("only the owner can finalize", async () => {
  const ctx = await setup();
  const res = await take(ctx.slug, { written: false });
  const stranger = makeUser();
  assert.equal((await request(app).post(`${base(ctx, res)}/finalize`).set(auth(stranger.token))).status, 404);
  assert.equal((await request(app).post(`${base(ctx, res)}/finalize`)).status, 401);
  assert.equal((await request(app).post(`${base(ctx, res)}/unfinalize`).set(auth(stranger.token))).status, 404);
  assert.equal((await request(app).post(`/api/assessments/${ctx.id}/attempts/finalize-all`).set(auth(stranger.token))).status, 404);
  assert.equal((await result(ctx, res)).body.status, "pending");
});

test("finalize all publishes what is fully marked and skips what still needs grading", async () => {
  const ctx = await setup();
  const ready = await take(ctx.slug, { written: false });
  const waiting = await take(ctx.slug); // written answer ungraded
  const out = await request(app).post(`/api/assessments/${ctx.id}/attempts/finalize-all`).set(auth(ctx.token));
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { finalized: 1, needGrading: 1 });
  assert.equal((await result(ctx, ready)).body.status, "final");
  assert.equal((await result(ctx, waiting)).body.status, "pending");

  const list = await request(app).get(`/api/assessments/${ctx.id}/attempts`).set(auth(ctx.token));
  assert.equal(list.body.stats.awaitingFinalization, 1);
  assert.deepEqual(list.body.attempts.map((a) => a.finalized).sort(), [false, true]);
});

test("a logged-in student sees 'awaiting result' with no marks, then the result once finalized", async () => {
  const ctx = await setup();
  const student = makeUser();
  const res = await take(ctx.slug, { bearer: student.token, written: false });

  const list = await request(app).get("/api/my-attempts").set(auth(student.token));
  const row = list.body.attempts[0];
  assert.equal(row.resultsPending, true);
  for (const key of ["score", "totalMarks", "percentage"]) assert.equal(key in row, false, key);
  const one = await request(app).get(`/api/my-attempts/${row._id}`).set(auth(student.token));
  assert.equal(one.body.attempt.resultsPending, true);
  assert.equal(one.body.review, null);

  await finalize(ctx, res);
  const after = await request(app).get("/api/my-attempts").set(auth(student.token));
  assert.equal(after.body.attempts[0].resultsPending, false);
  assert.equal(after.body.attempts[0].score, 2);
});

test("the leaderboard only ranks finalized results", async () => {
  const ctx = await setup({ showLeaderboard: true });
  const a = await take(ctx.slug, { written: false });
  await take(ctx.slug, { written: false });
  assert.deepEqual((await request(app).get(`/api/assessments/shared/${ctx.slug}/leaderboard`)).body.leaderboard, []);
  await finalize(ctx, a);
  assert.equal((await request(app).get(`/api/assessments/shared/${ctx.slug}/leaderboard`)).body.leaderboard.length, 1);
});

test("history and the CSV show which results still need finalizing", async () => {
  const ctx = await setup();
  const a = await take(ctx.slug, { written: false });
  await take(ctx.slug, { written: false });
  await finalize(ctx, a);

  const h = await request(app).get("/api/assessments/history").set(auth(ctx.token));
  assert.equal(h.body.assessments[0].toFinalizeCount, 1);

  const csv = await request(app).get(`/api/assessments/${ctx.id}/attempts.csv`).set(auth(ctx.token));
  const text = csv.text.replace(/^﻿/, "");
  assert.equal((text.match(/,Final,/g) || []).length, 1);
  assert.equal((text.match(/,Not finalized,/g) || []).length, 1);
});

test("attempts saved before this rule existed stay visible to their students", async () => {
  const ctx = await setup();
  const res = await take(ctx.slug, { written: false });
  const doc = Assessments.findOne((x) => x._id === ctx.id);
  // an old attempt has no finalizedAt field at all
  Assessments.update(ctx.id, {
    attempts: doc.attempts.map((t) => {
      const copy = { ...t };
      delete copy.finalizedAt;
      return copy;
    }),
  });
  const out = await result(ctx, res);
  assert.equal(out.body.status, "final");
  assert.equal(out.body.score, 2);
});
