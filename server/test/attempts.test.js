const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const { Assessments, Questions } = require("../models");
const attemptToken = require("../utils/attemptToken");

const questions = () => [
  { text: "Pick B", type: "mcq", options: ["A", "B", "C"], correctAnswer: "B", marks: 2, section: "S" },
  { text: "Pick A and C", type: "msq", options: ["A", "B", "C", "D"], correctAnswer: "A, C", marks: 3, section: "S" },
  { text: "Explain recursion", type: "short", options: [], correctAnswer: "calls itself", marks: 4, section: "S" },
  { text: "Write code", type: "coding", options: [], correctAnswer: "code", marks: 6, section: "S" },
];

// Saves a paper, shares it, returns everything a test needs.
async function setup({ share = {}, payload = {} } = {}) {
  const { token, user } = makeUser();
  const save = await request(app)
    .post("/api/assessments/save")
    .set(auth(token))
    .send({
      assessment: samplePayload({
        topic: "Attempt Topic",
        questions: questions(),
        totalQuestions: 4,
        totalDurationMinutes: 30,
        negativeMarking: { enabled: true, value: 1 },
        ...payload,
      }),
    });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  const id = save.body.assessmentId;
  const shared = await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send(share);
  assert.equal(shared.status, 200, JSON.stringify(shared.body));
  return { token, user, id, slug: shared.body.shareSlug };
}

const start = (slug, body = {}) => request(app).post(`/api/assessments/shared/${slug}/start`).send(body);
const submit = (slug, body) => request(app).post(`/api/assessments/shared/${slug}/submit`).send(body);
const qid = (started, text) => started.body.assessment.questions.find((q) => q.text === text)._id;

// Starts and submits in one go. `pick(qidOf)` returns the answers array.
async function take(slug, pick, extra = {}) {
  const s = await start(slug, { respondentEmail: extra.respondentEmail, code: extra.code });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const id = (t) => qid(s, t);
  const res = await submit(slug, { respondentName: "Stu", attemptToken: s.body.attemptToken, answers: pick(id), ...extra });
  return { s, res };
}

const receiptAttemptId = (res) => res.body.receipt.split(".")[1];

// What the teacher sees for a just-submitted attempt, shaped like the numbers
// a student used to get back on submit. Students no longer get any of this.
async function seen(ctx, res) {
  const d = await request(app).get(`/api/assessments/${ctx.id}/attempts/${receiptAttemptId(res)}`).set(auth(ctx.token));
  assert.equal(d.status, 200, JSON.stringify(d.body));
  const a = d.body.attempt;
  return {
    score: a.score,
    totalMarks: a.totalMarks,
    percentage: a.percentage,
    pendingCount: a.pendingCount,
    pendingMarks: a.pendingMarks,
    review: d.body.questions,
  };
}

// Gives every written answer still waiting `marks` (capped at its worth),
// finalizes the attempt, and returns what the student can read afterwards.
async function publish(ctx, res, marks = 0) {
  const aid = receiptAttemptId(res);
  const base = `/api/assessments/${ctx.id}/attempts/${aid}`;
  const d = await request(app).get(base).set(auth(ctx.token));
  const waiting = d.body.questions.filter((q) => !q.auto && q.yourAnswer && (q.awarded === null || q.awarded === undefined));
  if (waiting.length) {
    const body = Object.fromEntries(waiting.map((q) => [q.questionId, Math.min(marks, q.marks)]));
    const g = await request(app).patch(`${base}/grade`).set(auth(ctx.token)).send({ marks: body });
    assert.equal(g.status, 200, JSON.stringify(g.body));
  }
  const f = await request(app).post(`${base}/finalize`).set(auth(ctx.token));
  assert.equal(f.status, 200, JSON.stringify(f.body));
  const out = await request(app).get(`/api/assessments/shared/${ctx.slug}/result/${aid}`);
  assert.equal(out.status, 200, JSON.stringify(out.body));
  return out.body;
}

// Grades and finalizes every attempt of an assessment.
async function publishAll(ctx) {
  const list = await request(app).get(`/api/assessments/${ctx.id}/attempts`).set(auth(ctx.token));
  for (const row of list.body.attempts) {
    const base = `/api/assessments/${ctx.id}/attempts/${row._id}`;
    const d = await request(app).get(base).set(auth(ctx.token));
    const waiting = d.body.questions.filter((q) => !q.auto && q.yourAnswer && (q.awarded === null || q.awarded === undefined));
    if (waiting.length) {
      await request(app).patch(`${base}/grade`).set(auth(ctx.token)).send({ marks: Object.fromEntries(waiting.map((q) => [q.questionId, 0])) });
    }
    const f = await request(app).post(`${base}/finalize`).set(auth(ctx.token));
    assert.equal(f.status, 200, JSON.stringify(f.body));
  }
}

const allRight = (id) => [
  { questionId: id("Pick B"), answer: "B" },
  { questionId: id("Pick A and C"), answer: "C, A" },
  { questionId: id("Explain recursion"), answer: "it calls itself" },
];

// ---------- info / start ----------
test("info and start never leak answers and do include marks and totals", async () => {
  const { slug } = await setup();
  const info = await request(app).get(`/api/assessments/shared/${slug}/info`);
  assert.equal(info.status, 200);
  assert.equal(info.body.totalMarks, 15);
  assert.equal(info.body.negativeMarking.enabled, true);

  const s = await start(slug);
  assert.equal(s.status, 200);
  assert.equal(s.body.assessment.totalMarks, 15);
  assert.ok(s.body.secondsLeft > 0 && s.body.secondsLeft <= 1800);
  const text = JSON.stringify(s.body);
  assert.equal(text.includes("correctAnswer"), false);
  assert.equal(text.includes("calls itself"), false);
  assert.equal(s.body.assessment.questions[0].marks, 2);
});

test("unknown slug is 404 everywhere", async () => {
  for (const [m, p] of [["get", "info"], ["post", "start"], ["post", "submit"], ["get", "leaderboard"]]) {
    const r = await request(app)[m](`/api/assessments/shared/nope/${p}`).send({});
    assert.equal(r.status, 404, p);
  }
});

// ---------- submit & scoring ----------
test("a full submission is marked on the server with negative marking and pending written answers", async () => {
  const ctx = await setup();
  const { res } = await take(ctx.slug, (id) => [
    { questionId: id("Pick B"), answer: "A" }, // wrong: -1
    { questionId: id("Pick A and C"), answer: "A, C" }, // right: +3
    { questionId: id("Explain recursion"), answer: "calls itself" }, // pending
  ]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const v = await seen(ctx, res);
  assert.equal(v.score, 2);
  assert.equal(v.totalMarks, 15);
  assert.equal(v.percentage, 13.3);
  assert.equal(v.pendingCount, 1);
  assert.equal(v.pendingMarks, 4);
  assert.equal(v.review.length, 4);
  assert.deepEqual(v.review.map((r) => r.status), ["wrong", "correct", "pending", "unanswered"]);
});

test("the score never drops below zero", async () => {
  const ctx = await setup();
  const { res } = await take(ctx.slug, (id) => [
    { questionId: id("Pick B"), answer: "A" },
    { questionId: id("Pick A and C"), answer: "B" },
  ]);
  const v = await seen(ctx, res);
  assert.equal(v.score, 0);
  assert.equal(v.percentage, 0);
});

test("a blank multiple-answer question isn't penalised", async () => {
  const ctx = await setup();
  const { res } = await take(ctx.slug, (id) => [{ questionId: id("Pick A and C"), answer: "" }]);
  assert.equal((await seen(ctx, res)).score, 0);
});

test("junk answers are ignored and long answers are capped", async () => {
  const { slug, token, id } = await setup();
  const { res } = await take(slug, (qi) => [
    { questionId: "nope", answer: "B" },
    null,
    { questionId: qi("Pick B"), answer: 5 },
    { questionId: qi("Explain recursion"), answer: "x".repeat(20000) },
  ]);
  assert.equal(res.status, 200);
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const detail = await request(app).get(`/api/assessments/${id}/attempts/${list.body.attempts[0]._id}`).set(auth(token));
  const row = detail.body.questions.find((q) => q.text === "Explain recursion");
  assert.equal(row.yourAnswer.length, 10000);
});

test("showReview off means no review once the result is published", async () => {
  const ctx = await setup({ share: { showReview: false } });
  const { res } = await take(ctx.slug, allRight);
  const out = await publish(ctx, res);
  assert.equal(out.reviewEnabled, false);
  assert.equal(out.review, null);
  assert.equal(out.score, 5);
});

// ---------- timer ----------
function tokenFor(aid, minutesAgo, dur = 30) {
  return attemptToken.issue({ sid: `sid-${Math.random()}`, assessmentId: aid, startedAt: Date.now() - minutesAgo * 60000, durationMinutes: dur });
}

test("submitting after the time limit is refused, inside the grace window it's accepted", async () => {
  const { slug, id } = await setup();
  const late = await submit(slug, { respondentName: "L", attemptToken: tokenFor(id, 32), answers: [] });
  assert.equal(late.status, 403);
  assert.match(late.body.message, /Time is up/);
  const grace = await submit(slug, { respondentName: "G", attemptToken: tokenFor(id, 30.5), answers: [] });
  assert.equal(grace.status, 200);
});

test("forged, missing, foreign and login tokens are all refused", async () => {
  const a = await setup();
  const b = await setup();
  const jwt = require("jsonwebtoken");
  const good = tokenFor(a.id, 1);
  const forged = good.slice(0, -3) + "abc";
  const login = jwt.sign({ id: "x" }, process.env.JWT_SECRET);
  for (const t of [undefined, "", "garbage", forged, login, tokenFor(b.id, 1)]) {
    const r = await submit(a.slug, { attemptToken: t, answers: [] });
    assert.equal(r.status, 400, String(t));
  }
});

test("the same attempt can't be submitted twice", async () => {
  const { slug } = await setup();
  const s = await start(slug);
  const body = { attemptToken: s.body.attemptToken, answers: [] };
  assert.equal((await submit(slug, body)).status, 200);
  assert.equal((await submit(slug, body)).status, 409);
});

test("refreshing with the resume token keeps the original clock", async () => {
  const { slug, id } = await setup();
  const old = tokenFor(id, 10);
  const r = await start(slug, { resumeToken: old });
  assert.ok(r.body.secondsLeft <= 20 * 60 && r.body.secondsLeft > 19 * 60 - 5);
});

test("starting again with the same email doesn't reset the clock", async () => {
  const { slug, id } = await setup();
  const first = await start(slug, { respondentEmail: "Re@Example.com" });
  // age the stored session by 10 minutes
  const a = Assessments.findOne((x) => x._id === id);
  Assessments.update(id, { sessions: a.sessions.map((s) => ({ ...s, startedAt: s.startedAt - 10 * 60000 })) });
  const again = await start(slug, { respondentEmail: "re@example.com" });
  assert.ok(again.body.secondsLeft < 20 * 60 + 5);
  const p1 = attemptToken.verify(first.body.attemptToken);
  const p2 = attemptToken.verify(again.body.attemptToken);
  assert.equal(p1.sid, p2.sid);
});

test("an expired session gives a fresh one instead of a dead clock", async () => {
  const { slug, id } = await setup();
  await start(slug, { respondentEmail: "x@example.com" });
  const a = Assessments.findOne((x) => x._id === id);
  Assessments.update(id, { sessions: a.sessions.map((s) => ({ ...s, startedAt: s.startedAt - 40 * 60000 })) });
  const again = await start(slug, { respondentEmail: "x@example.com" });
  assert.ok(again.body.secondsLeft > 29 * 60);
});

test("an untimed paper has no countdown", async () => {
  const { slug } = await setup({ payload: { totalDurationMinutes: 0 } });
  const s = await start(slug);
  assert.equal(s.body.secondsLeft, null);
});

// ---------- locks ----------
test("one attempt per email, and a bad email is rejected", async () => {
  const { slug } = await setup({ share: { oneAttemptPerEmail: true } });
  assert.equal((await start(slug)).status, 400);
  assert.equal((await start(slug, { respondentEmail: "not-an-email" })).status, 400);
  const first = await take(slug, allRight, { respondentEmail: "one@example.com" });
  assert.equal(first.res.status, 200);
  const second = await start(slug, { respondentEmail: "ONE@example.com" });
  assert.equal(second.status, 403);
});

test("wrong access code and closed schedule are enforced at start and submit", async () => {
  const { slug } = await setup({ share: { accessCode: "letmein" } });
  assert.equal((await start(slug, { code: "no" })).status, 403);
  const s = await start(slug, { code: "letmein" });
  assert.equal(s.status, 200);
  assert.equal((await submit(slug, { attemptToken: s.body.attemptToken, answers: [], code: "wrong" })).status, 403);

  const closed = await setup({ share: { endsAt: new Date(Date.now() - 1000).toISOString() } });
  assert.equal((await start(closed.slug)).status, 403);
});

test("closing time before opening time is rejected", async () => {
  const { token, id } = await setup();
  const r = await request(app)
    .post(`/api/assessments/${id}/share`)
    .set(auth(token))
    .send({ startsAt: "2030-01-02T00:00:00Z", endsAt: "2030-01-01T00:00:00Z" });
  assert.equal(r.status, 400);
});

// ---------- owner results / grading ----------
test("owner sees results and stats; others get 404 / 401", async () => {
  const { token, id, slug } = await setup();
  await take(slug, allRight, { respondentEmail: "a@example.com" });
  await take(slug, (i) => [{ questionId: i("Pick B"), answer: "B" }], { respondentEmail: "b@example.com" });

  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  assert.equal(list.status, 200);
  assert.equal(list.body.stats.count, 2);
  assert.equal(list.body.stats.highest, 5);
  assert.equal(list.body.stats.lowest, 2);
  assert.equal(list.body.stats.average, 3.5);
  assert.equal(list.body.stats.awaitingReview, 1);
  assert.equal(list.body.attempts[0].totalMarks, 15);

  const other = makeUser();
  assert.equal((await request(app).get(`/api/assessments/${id}/attempts`).set(auth(other.token))).status, 404);
  assert.equal((await request(app).get(`/api/assessments/${id}/attempts`)).status, 401);
  assert.equal((await request(app).get(`/api/assessments/${id}/attempts.csv`).set(auth(other.token))).status, 404);
});

test("grading written answers updates the total, and bad marks are rejected", async () => {
  const { token, id, slug } = await setup();
  await take(slug, allRight);
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const aid = list.body.attempts[0]._id;
  const detail = await request(app).get(`/api/assessments/${id}/attempts/${aid}`).set(auth(token));
  const written = detail.body.questions.find((q) => q.text === "Explain recursion");

  const grade = (marks) => request(app).patch(`/api/assessments/${id}/attempts/${aid}/grade`).set(auth(token)).send({ marks });
  assert.equal((await grade({ [written.questionId]: 9 })).status, 400);
  assert.equal((await grade({ [written.questionId]: "abc" })).status, 400);
  assert.equal((await grade("x")).status, 400);

  const ok = await grade({ [written.questionId]: 3.5 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.attempt.score, 8.5);
  assert.equal(ok.body.attempt.pendingCount, 0);

  const after = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  assert.equal(after.body.stats.awaitingReview, 0);
  assert.equal(after.body.attempts[0].score, 8.5);

  const other = makeUser();
  const denied = await request(app).patch(`/api/assessments/${id}/attempts/${aid}/grade`).set(auth(other.token)).send({ marks: {} });
  assert.equal(denied.status, 404);
});

test("grading an unknown attempt is 404", async () => {
  const { token, id } = await setup();
  const r = await request(app).patch(`/api/assessments/${id}/attempts/zzz/grade`).set(auth(token)).send({ marks: {} });
  assert.equal(r.status, 404);
});

test("deleting an attempt works and frees that email to try again", async () => {
  const { token, id, slug } = await setup({ share: { oneAttemptPerEmail: true } });
  await take(slug, allRight, { respondentEmail: "d@example.com" });
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const del = await request(app).delete(`/api/assessments/${id}/attempts/${list.body.attempts[0]._id}`).set(auth(token));
  assert.equal(del.status, 200);
  assert.equal((await request(app).delete(`/api/assessments/${id}/attempts/${list.body.attempts[0]._id}`).set(auth(token))).status, 404);
  assert.equal((await start(slug, { respondentEmail: "d@example.com" })).status, 200);
});

test("CSV has a BOM, per-question marks, blanks for pending, and neutralises formulas", async () => {
  const { token, id, slug } = await setup();
  await take(slug, (i) => [
    { questionId: i("Pick B"), answer: "A" },
    { questionId: i("Explain recursion"), answer: "text" },
  ], { respondentEmail: "c@example.com" });
  // rename the student to a formula
  const a = Assessments.findOne((x) => x._id === id);
  Assessments.update(id, { attempts: a.attempts.map((t) => ({ ...t, respondentName: '=HYPERLINK("x")' })) });

  const r = await request(app).get(`/api/assessments/${id}/attempts.csv`).set(auth(token)).buffer(true).parse((res, cb) => {
    let d = "";
    res.setEncoding("utf8");
    res.on("data", (c) => (d += c));
    res.on("end", () => cb(null, d));
  });
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /text\/csv/);
  assert.match(r.headers["content-disposition"], /attempt-topic-results\.csv/);
  const text = r.body;
  assert.ok(text.startsWith("﻿"));
  const lines = text.replace(/\r\n$/, "").split("\r\n");
  assert.match(lines[0], /^﻿Name,Email,Score,Out of,Percent,Status,Submitted at,Time taken \(m:ss\),Tab switches,Q1 \(2\),Q2 \(3\),Q3 \(4\),Q4 \(6\)$/);
  assert.ok(lines[1].startsWith(`"'=HYPERLINK(""x"")",c@example.com,0,15,0,Awaiting review (1)`), lines[1]);
  assert.ok(lines[1].endsWith(",-1,0,,0"), lines[1]);
  assert.match(lines[1], /,\d+:\d\d,0,-1,/); // wrong -1, blank msq 0, pending blank, blank coding 0
});

test("a question removed by an admin disappears from new attempts but old results still open", async () => {
  const { token, id, slug } = await setup();
  await take(slug, allRight);
  const a = Assessments.findOne((x) => x._id === id);
  Questions.update(a.questions[0], { moderation: { status: "removed" } });

  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  assert.equal(list.status, 200);
  const detail = await request(app).get(`/api/assessments/${id}/attempts/${list.body.attempts[0]._id}`).set(auth(token));
  assert.equal(detail.status, 200);
  const s = await start(slug);
  assert.equal(s.body.assessment.questions.length, 3);
});

test("attempts saved before per-question marking existed are graded when read", async () => {
  const { token, id, slug } = await setup();
  const s = await start(slug);
  const a = Assessments.findOne((x) => x._id === id);
  const bId = qid(s, "Pick B");
  Assessments.update(id, {
    attempts: [{ _id: "legacy1", respondentName: "Old", respondentEmail: "", answers: [{ questionId: bId, answer: "B" }], score: 2, submittedAt: new Date().toISOString() }],
  });
  assert.ok(a);
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  assert.equal(list.body.attempts[0].score, 2);
  assert.equal(list.body.attempts[0].totalMarks, 15);
  Assessments.update(id, { showLeaderboard: true });
  const g = await request(app).get(`/api/assessments/shared/${slug}/leaderboard`);
  assert.equal(g.body.leaderboard[0].score, 2);
});

// ---------- leaderboard / history ----------
test("leaderboard orders by score, then speed, and flags provisional scores", async () => {
  const { id, slug } = await setup({ share: { showLeaderboard: true } });
  await take(slug, (i) => [{ questionId: i("Pick B"), answer: "B" }], { respondentName: "Slow" });
  await take(slug, (i) => [{ questionId: i("Pick B"), answer: "B" }]);
  await take(slug, allRight);
  // Nobody is ranked until the teacher has finalized their result.
  const early = await request(app).get(`/api/assessments/shared/${slug}/leaderboard`);
  assert.deepEqual(early.body.leaderboard, []);
  const a = Assessments.findOne((x) => x._id === id);
  const names = ["Slow", "Fast", "Top"];
  Assessments.update(id, {
    attempts: a.attempts.map((t, n) => ({
      ...t,
      respondentName: names[n],
      durationSeconds: n === 0 ? 900 : 100,
      finalizedAt: new Date().toISOString(),
    })),
  });
  const g = await request(app).get(`/api/assessments/shared/${slug}/leaderboard`);
  assert.deepEqual(g.body.leaderboard.map((r) => r.respondentName), ["Top", "Fast", "Slow"]);
  assert.equal(g.body.leaderboard[0].provisional, true);
  assert.equal(g.body.leaderboard[1].provisional, false);
  assert.equal(g.body.leaderboard[0].totalMarks, 15);
});

test("history carries attempt counts without the raw attempts", async () => {
  const { token, slug } = await setup();
  await take(slug, allRight);
  const h = await request(app).get("/api/assessments/history").set(auth(token));
  const row = h.body.assessments ? h.body.assessments[0] : h.body[0];
  assert.equal(row.attemptCount, 1);
  assert.equal(row.pendingReviewCount, 1);
  assert.equal(JSON.stringify(h.body).includes("perQuestion"), false);
});

test("other students' scores are private by default; students only get their own result", async () => {
  const ctx = await setup();
  const { id, token, slug } = ctx;
  const { res } = await take(slug, allRight, { respondentName: "Mine" });
  const out = await publish(ctx, res);
  assert.equal(out.leaderboardEnabled, false);
  assert.equal(JSON.stringify(out).includes("respondent"), false);

  assert.equal((await request(app).get(`/api/assessments/shared/${slug}/info`)).body.leaderboardEnabled, false);
  assert.equal((await request(app).get(`/api/assessments/shared/${slug}/leaderboard`)).status, 403);

  // the owner can still see everyone
  assert.equal((await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token))).body.attempts.length, 1);

  // and can opt in
  await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send({ showLeaderboard: true });
  assert.equal((await request(app).get(`/api/assessments/shared/${slug}/leaderboard`)).status, 200);
  // re-saving other settings keeps the choice
  const again = await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send({ accessCode: "" });
  assert.equal(again.body.showLeaderboard, true);
});

// ---------- student accounts ----------
async function takeAs(student, slug, pick, extra = {}) {
  const s = await start(slug, extra).set(auth(student.token));
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const id = (t) => qid(s, t);
  const res = await submit(slug, { attemptToken: s.body.attemptToken, answers: pick(id), ...extra }).set(auth(student.token));
  return { s, res };
}

test("a logged-in student's attempts are linked to the account and listed only for them", async () => {
  const ctx = await setup();
  const { slug } = ctx;
  const a = makeUser();
  const b = makeUser();
  const r1 = await takeAs(a, slug, allRight);
  assert.equal(r1.res.status, 200);
  await take(slug, allRight); // a guest on the same assessment
  await takeAs(b, slug, (i) => [{ questionId: i("Pick B"), answer: "B" }]);
  await publishAll(ctx);

  const mineA = await request(app).get("/api/my-attempts").set(auth(a.token));
  assert.equal(mineA.status, 200);
  assert.equal(mineA.body.attempts.length, 1);
  assert.equal(mineA.body.attempts[0].topic, "Attempt Topic");
  assert.equal(mineA.body.attempts[0].score, 5);
  assert.equal(mineA.body.attempts[0].totalMarks, 15);

  const mineB = await request(app).get("/api/my-attempts").set(auth(b.token));
  assert.equal(mineB.body.attempts.length, 1);
  assert.equal(mineB.body.attempts[0].score, 2);

  assert.equal((await request(app).get("/api/my-attempts")).status, 401);
});

test("name and email come from the account when left blank", async () => {
  const { token, id, slug } = await setup();
  const a = makeUser();
  await takeAs(a, slug, allRight);
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  assert.equal(list.body.attempts[0].respondentName, a.user.name);
  assert.equal(list.body.attempts[0].respondentEmail, a.user.email.toLowerCase());
});

test("a student sees their own review but never another student's attempt", async () => {
  const ctx = await setup();
  const { slug } = ctx;
  const a = makeUser();
  const b = makeUser();
  await takeAs(a, slug, allRight);
  await publishAll(ctx);
  const mine = (await request(app).get("/api/my-attempts").set(auth(a.token))).body.attempts[0];

  const own = await request(app).get(`/api/my-attempts/${mine._id}`).set(auth(a.token));
  assert.equal(own.status, 200);
  assert.equal(own.body.review.length, 4);
  assert.equal(own.body.attempt.respondentEmail, undefined);

  assert.equal((await request(app).get(`/api/my-attempts/${mine._id}`).set(auth(b.token))).status, 404);
  assert.equal((await request(app).get(`/api/my-attempts/${mine._id}`)).status, 401);
});

test("with the review switched off the student's history has no answers", async () => {
  const ctx = await setup({ share: { showReview: false } });
  const { slug } = ctx;
  const a = makeUser();
  await takeAs(a, slug, allRight);
  await publishAll(ctx);
  const mine = (await request(app).get("/api/my-attempts").set(auth(a.token))).body.attempts[0];
  assert.equal(mine.reviewAvailable, false);
  const d = await request(app).get(`/api/my-attempts/${mine._id}`).set(auth(a.token));
  assert.equal(d.body.review, null);
});

test("one attempt per email also applies to the account, without typing an email", async () => {
  const { slug } = await setup({ share: { oneAttemptPerEmail: true } });
  const a = makeUser();
  assert.equal((await takeAs(a, slug, allRight)).res.status, 200);
  const again = await start(slug, {}).set(auth(a.token));
  assert.equal(again.status, 403);
  // a guest who gives a different email can still attempt
  assert.equal((await take(slug, allRight, { respondentEmail: "other@example.com" })).res.status, 200);
});

// ---------- per-question analytics ----------
test("question analytics: percent correct, option counts, hardest questions, written averages", async () => {
  const { token, id, slug } = await setup();
  // 3 students: right/right, wrong/right, blank
  await take(slug, allRight);
  await take(slug, (i) => [
    { questionId: i("Pick B"), answer: "A" },
    { questionId: i("Pick A and C"), answer: "A, C" },
    { questionId: i("Explain recursion"), answer: "text" },
  ]);
  await take(slug, () => []);

  const r = await request(app).get(`/api/assessments/${id}/question-analytics`).set(auth(token));
  assert.equal(r.status, 200);
  assert.equal(r.body.attempts, 3);
  const [b, msq, rec, code] = r.body.questions;
  assert.equal(b.percentCorrect, 33.3);
  assert.equal(b.correct, 1);
  assert.equal(b.wrong, 1);
  assert.equal(b.unanswered, 1);
  assert.deepEqual(b.options.map((o) => [o.option, o.count, o.correct]), [["A", 1, false], ["B", 1, true], ["C", 0, false]]);
  assert.equal(msq.percentCorrect, 66.7);
  assert.deepEqual(msq.options.filter((o) => o.count).map((o) => [o.option, o.count]), [["A", 2], ["C", 2]]);
  assert.equal(rec.auto, false);
  assert.equal(rec.pending, 2);
  assert.equal(rec.averagePercent, null);
  assert.equal(code.answered, 0);
  assert.equal(r.body.hardest[0], b.questionId);
  assert.equal(r.body.hardest.includes(rec.questionId), false);

  // grade one written answer: 3 of 4 marks -> 75%
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const withText = list.body.attempts.find((a) => a.pendingCount > 0);
  await request(app).patch(`/api/assessments/${id}/attempts/${withText._id}/grade`).set(auth(token)).send({ marks: { [rec.questionId]: 3 } });
  const again = await request(app).get(`/api/assessments/${id}/question-analytics`).set(auth(token));
  assert.equal(again.body.questions[2].averagePercent, 75);
  assert.equal(again.body.questions[2].graded, 1);
});

test("question analytics with no attempts is empty-safe and owner-only", async () => {
  const { token, id } = await setup();
  const r = await request(app).get(`/api/assessments/${id}/question-analytics`).set(auth(token));
  assert.equal(r.body.attempts, 0);
  assert.equal(r.body.questions[0].percentCorrect, 0);
  assert.deepEqual(r.body.hardest, []);
  const other = makeUser();
  assert.equal((await request(app).get(`/api/assessments/${id}/question-analytics`).set(auth(other.token))).status, 404);
  assert.equal((await request(app).get(`/api/assessments/${id}/question-analytics`)).status, 401);
});

// ---------- anti-cheating ----------
test("shuffle: every student gets the same questions, but not always the same order", async () => {
  const { slug } = await setup({ share: { shuffleQuestions: true } });
  const orders = new Set();
  for (let n = 0; n < 15; n += 1) {
    const s = await start(slug);
    const ids = s.body.assessment.questions.map((q) => q._id);
    assert.equal(new Set(ids).size, 4);
    orders.add(ids.join(","));
  }
  assert.ok(orders.size > 1, "order should vary between students");
  assert.equal((await request(app).get(`/api/assessments/shared/${slug}/info`)).body.shuffleQuestions, true);
});

test("without shuffle the paper order is kept", async () => {
  const { slug } = await setup();
  for (let n = 0; n < 5; n += 1) {
    const s = await start(slug);
    assert.deepEqual(s.body.assessment.questions.map((q) => q.text), ["Pick B", "Pick A and C", "Explain recursion", "Write code"]);
  }
});

test("shuffling doesn't affect marking", async () => {
  const ctx = await setup({ share: { shuffleQuestions: true } });
  const { res } = await take(ctx.slug, allRight);
  const out = await publish(ctx, res);
  assert.equal(out.score, 5);
  assert.deepEqual(out.review.map((r) => r.text), ["Pick B", "Pick A and C", "Explain recursion", "Write code"]);
});

test("tab switches are stored, capped, shown to the owner and put in the CSV", async () => {
  const { token, id, slug } = await setup();
  await take(slug, allRight, { tabSwitches: 3, awaySeconds: 42 });
  await take(slug, allRight, { tabSwitches: 5000000, awaySeconds: -4 });
  await take(slug, allRight, { tabSwitches: "abc" });
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const counts = list.body.attempts.map((a) => a.tabSwitches).sort((a, b) => a - b);
  assert.deepEqual(counts, [0, 3, 999]);
  assert.equal(list.body.attempts.find((a) => a.tabSwitches === 3).awaySeconds, 42);
  const csv = await request(app).get(`/api/assessments/${id}/attempts.csv`).set(auth(token));
  assert.match(csv.text, /Tab switches/);
});

test("tracking can be switched off, and then nothing is recorded", async () => {
  const { token, id, slug } = await setup({ share: { trackTabSwitches: false } });
  assert.equal((await request(app).get(`/api/assessments/shared/${slug}/info`)).body.trackTabSwitches, false);
  await take(slug, allRight, { tabSwitches: 7 });
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  assert.equal(list.body.attempts[0].tabSwitches, null);
  // saving other settings later keeps the choice
  const again = await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send({ accessCode: "x" });
  assert.equal(again.body.security.trackTabSwitches, false);
});

test("tab-switch tracking is on by default", async () => {
  const { slug } = await setup();
  assert.equal((await request(app).get(`/api/assessments/shared/${slug}/info`)).body.trackTabSwitches, true);
});

// ---------- admin overview ----------
test("admin list shows attempt counts and average for every assessment", async () => {
  const { slug, id } = await setup();
  await take(slug, allRight); // 5/15 = 33.3, one written pending
  await take(slug, (i) => [{ questionId: i("Pick B"), answer: "B" }]); // 2/15 = 13.3
  const admin = makeUser("admin");
  const r = await request(app).get("/api/admin/assessments?search=Attempt Topic&limit=50").set(auth(admin.token));
  assert.equal(r.status, 200);
  const row = r.body.assessments.find((a) => a._id === id);
  assert.equal(row.attemptCount, 2);
  assert.equal(row.averagePercentage, 23.3);
  assert.equal(row.pendingReviewCount, 1);
  assert.equal(row.isShareable, true);
  assert.equal(JSON.stringify(r.body).includes("respondentEmail"), false, "no student data in the list");
});

test("admin stats include totals across the platform", async () => {
  const { slug } = await setup();
  await take(slug, allRight);
  const admin = makeUser("admin");
  const r = await request(app).get("/api/admin/stats").set(auth(admin.token));
  assert.ok(r.body.totalAttempts >= 1);
  assert.ok(r.body.averageScorePercentage > 0);
  assert.ok(r.body.attemptsAwaitingReview >= 1);
  const user = makeUser();
  assert.equal((await request(app).get("/api/admin/stats").set(auth(user.token))).status, 403);
});

test("an admin can open, grade and export another teacher's results, but not change their share settings", async () => {
  const { id, slug } = await setup();
  await take(slug, allRight);
  const admin = makeUser("admin");

  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(admin.token));
  assert.equal(list.status, 200);
  assert.equal(list.body.stats.count, 1);
  const aid = list.body.attempts[0]._id;
  assert.equal((await request(app).get(`/api/assessments/${id}/attempts/${aid}`).set(auth(admin.token))).status, 200);
  assert.equal((await request(app).get(`/api/assessments/${id}/attempts.csv`).set(auth(admin.token))).status, 200);
  assert.equal((await request(app).get(`/api/assessments/${id}/question-analytics`).set(auth(admin.token))).status, 200);

  const detail = await request(app).get(`/api/assessments/${id}/attempts/${aid}`).set(auth(admin.token));
  const written = detail.body.questions.find((q) => q.text === "Explain recursion");
  const graded = await request(app).patch(`/api/assessments/${id}/attempts/${aid}/grade`).set(auth(admin.token)).send({ marks: { [written.questionId]: 4 } });
  assert.equal(graded.status, 200);
  assert.equal(graded.body.attempt.score, 9);

  assert.equal((await request(app).post(`/api/assessments/${id}/share`).set(auth(admin.token)).send({})).status, 404);
});

// ---------- coding questions with test cases ----------
const codePaper = () => [
  {
    text: "Double the number",
    type: "coding",
    options: [],
    correctAnswer: "print n*2",
    marks: 6,
    section: "S",
    testCases: [
      { input: "2", expectedOutput: "4" },
      { input: "5", expectedOutput: "10" },
      { input: "7777", expectedOutput: "15554", hidden: true },
    ],
  },
  { text: "Pick B", type: "mcq", options: ["A", "B", "C"], correctAnswer: "B", marks: 2, section: "S" },
];
const codeSetup = (share = {}) => setup({ share, payload: { questions: codePaper(), totalQuestions: 2, negativeMarking: { enabled: false, value: 0 } } });
const DOUBLE = "console.log(Number(input) * 2)";
const takeCode = (slug, code) =>
  take(slug, (id) => [{ questionId: id("Double the number"), answer: code }, { questionId: id("Pick B"), answer: "B" }]);

test("coding: start shows visible tests only, never hidden ones or the reference solution", async () => {
  const { slug } = await codeSetup();
  const s = await start(slug);
  const q = s.body.assessment.questions.find((x) => x.type === "coding");
  assert.equal(q.autoRun, true);
  assert.deepEqual(q.sampleTests, [{ input: "2", expectedOutput: "4" }, { input: "5", expectedOutput: "10" }]);
  const text = JSON.stringify(s.body);
  for (const secret of ["7777", "15554", "print n*2", "testCases", "hidden"]) assert.equal(text.includes(secret), false, secret);
});

test("coding: a correct program earns full marks automatically", async () => {
  const ctx = await codeSetup();
  const { token, id, slug } = ctx;
  const { res } = await takeCode(slug, DOUBLE);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const v = await seen(ctx, res);
  assert.equal(v.score, 8);
  assert.equal(v.pendingCount, 0);
  const row = v.review.find((r) => r.type === "coding");
  assert.deepEqual(row.codeRun, { passed: 3, total: 3 });
  assert.equal(row.awarded, 6);
  assert.equal(JSON.stringify(v).includes("7777"), false);
  const stats = await request(app).get(`/api/assessments/${id}/question-analytics`).set(auth(token));
  assert.equal(stats.body.questions[0].graded, 1);
});

test("coding: partial credit, and a program that only handles the examples fails the hidden test", async () => {
  const ctx = await codeSetup();
  const { res } = await takeCode(ctx.slug, 'const n = Number(input); console.log(n === 2 ? 4 : n === 5 ? 10 : 0)');
  const v = await seen(ctx, res);
  assert.equal(v.review.find((r) => r.type === "coding").codeRun.passed, 2);
  assert.equal(v.score, 4 + 2);
});

test("coding: a crashing, looping or malicious program just fails its tests and never hangs the submit", async () => {
  const ctx = await codeSetup();
  const { slug } = ctx;
  const loop = await takeCode(slug, 'if (input.trim() === "2") { while (true) {} } console.log(Number(input) * 2)');
  assert.equal((await seen(ctx, loop.res)).review.find((r) => r.type === "coding").codeRun.passed, 2);

  const evil = await takeCode(slug, 'console.log(require("fs").readFileSync("/etc/passwd", "utf8"))');
  assert.equal(evil.res.status, 200);
  const seenEvil = await seen(ctx, evil.res);
  const row = seenEvil.review.find((r) => r.type === "coding");
  assert.equal(row.codeRun.passed, 0);
  assert.equal(row.awarded, 0);
  assert.equal(JSON.stringify(evil.res.body).includes("root:"), false);
});

test("coding: blank code scores zero without running anything", async () => {
  const ctx = await codeSetup();
  const { res } = await take(ctx.slug, (id) => [{ questionId: id("Double the number"), answer: "  " }]);
  const v = await seen(ctx, res);
  assert.equal(v.score, 0);
  assert.equal(v.pendingCount, 0);
  assert.equal(v.review.find((r) => r.type === "coding").codeRun, null);
});

test("coding: if the sandbox can't run, the answer waits for the teacher instead of scoring zero", async () => {
  const runner = require("../services/codeRunner");
  const original = runner.runTests;
  runner.runTests = async () => ({ error: "sandbox unavailable" });
  try {
    const ctx = await codeSetup();
    const { res } = await takeCode(ctx.slug, DOUBLE);
    const v = await seen(ctx, res);
    assert.equal(v.pendingCount, 1);
    assert.equal(v.score, 2);
  } finally {
    runner.runTests = original;
  }
});

test("coding: the teacher can override the automatic mark, and a coding question without tests is still manual", async () => {
  const { token, id, slug } = await codeSetup();
  await takeCode(slug, "console.log(1)");
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const aid = list.body.attempts[0]._id;
  const detail = await request(app).get(`/api/assessments/${id}/attempts/${aid}`).set(auth(token));
  const code = detail.body.questions.find((q) => q.type === "coding");
  assert.equal(code.awarded, 0);
  const g = await request(app).patch(`/api/assessments/${id}/attempts/${aid}/grade`).set(auth(token)).send({ marks: { [code.questionId]: 3 } });
  assert.equal(g.status, 200);
  assert.equal(g.body.attempt.score, 5);

  const plain = await setup(); // its coding question has no tests
  const r = await take(plain.slug, (i) => [{ questionId: i("Write code"), answer: "x" }]);
  assert.equal((await seen(plain, r.res)).pendingCount, 1);
});

test("coding: a duplicate submit while code is running is refused", async () => {
  const { slug } = await codeSetup();
  const s = await start(slug);
  const idOf = (t) => qid(s, t);
  const body = { attemptToken: s.body.attemptToken, answers: [{ questionId: idOf("Double the number"), answer: DOUBLE }] };
  const [a, b] = await Promise.all([submit(slug, body), submit(slug, body)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
});

test("saving keeps cleaned test cases only on coding questions", async () => {
  const { Questions } = require("../models");
  const { token } = makeUser();
  const save = await request(app).post("/api/assessments/save").set(auth(token)).send({
    assessment: samplePayload({
      questions: [
        { text: "c", type: "coding", options: [], correctAnswer: "x", marks: 1, testCases: [{ input: "1", expectedOutput: "2" }, { input: "1", expectedOutput: "" }] },
        { text: "s", type: "short", options: [], correctAnswer: "x", marks: 1, testCases: [{ input: "1", expectedOutput: "2" }] },
      ],
      totalQuestions: 2,
    }),
  });
  assert.equal(save.status, 201);
  const { Assessments } = require("../models");
  const a = Assessments.findById(save.body.assessmentId);
  const [c, s] = a.questions.map((qid) => Questions.findById(qid));
  assert.deepEqual(c.testCases, [{ input: "1", expectedOutput: "2", hidden: false }]);
  assert.deepEqual(s.testCases, []);
});

// ---------- code editor: the language a coding answer was written in ----------
test("coding language: JavaScript is run and marked, the language is kept with the answer", async () => {
  const ctx = await codeSetup();
  const { res } = await takeCode(ctx.slug, DOUBLE);
  assert.equal(res.status, 200);
  const v = await seen(ctx, res);
  assert.equal(v.score, 8);
  assert.equal(v.review.find((r) => r.type === "coding").language, "javascript"); // no language sent = the old default
});

test("coding language: code in another language is stored with its language and never run on the server", async () => {
  const ctx = await codeSetup();
  const { res } = await take(ctx.slug, (id) => [
    { questionId: id("Double the number"), answer: "n = int(input())\nprint(n * 2)", language: "python" },
    { questionId: id("Pick B"), answer: "B" },
  ]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const v = await seen(ctx, res);
  const row = v.review.find((r) => r.type === "coding");
  assert.equal(row.language, "python");
  assert.equal(row.yourAnswer, "n = int(input())\nprint(n * 2)"); // indentation survives
  assert.equal(row.codeRun, null); // not run
  assert.equal(row.status, "pending"); // waits for the AI marker / teacher
  assert.equal(v.pendingCount, 1);
  assert.equal(v.score, 2); // only the MCQ so far
});

test("coding language: an unknown language is ignored, and a language on a non-coding answer is dropped", async () => {
  const ctx = await codeSetup();
  const { res } = await take(ctx.slug, (id) => [
    { questionId: id("Double the number"), answer: DOUBLE, language: "brainfudge" },
    { questionId: id("Pick B"), answer: "B", language: "python" },
  ]);
  assert.equal(res.status, 200);
  const v = await seen(ctx, res);
  assert.equal(v.review.find((r) => r.type === "coding").language, "javascript");
  assert.equal(v.score, 8); // fell back to JavaScript, so it still ran
  assert.equal(v.review.find((r) => r.type === "mcq").language, undefined);
});

test("coding language: the draft keeps the chosen language so a refresh restores it", async () => {
  const ctx = await codeSetup();
  const s = await start(ctx.slug);
  const codeId = qid(s, "Double the number");
  const put = await request(app)
    .put(`/api/assessments/shared/${ctx.slug}/draft`)
    .send({ attemptToken: s.body.attemptToken, answers: [{ questionId: codeId, answer: "print(1)", language: "python" }] });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const again = await start(ctx.slug, { resumeToken: s.body.attemptToken });
  assert.equal(again.status, 200);
  assert.equal(again.body.draft.answers[codeId], "print(1)");
  assert.equal(again.body.draft.languages[codeId], "python");
});

test("coding language: 'Run on examples' refuses a language that this server can't run", async () => {
  const ctx = await codeSetup();
  const s = await start(ctx.slug);
  const codeId = qid(s, "Double the number");
  const py = await request(app)
    .post(`/api/assessments/shared/${ctx.slug}/run-code`)
    .send({ attemptToken: s.body.attemptToken, questionId: codeId, code: "print(1)", language: "python" });
  assert.equal(py.status, 400);
  assert.match(py.body.message, /Python/); // no Judge0 set up on this server
  const js = await request(app)
    .post(`/api/assessments/shared/${ctx.slug}/run-code`)
    .send({ attemptToken: s.body.attemptToken, questionId: codeId, code: DOUBLE, language: "javascript" });
  assert.equal(js.status, 200, JSON.stringify(js.body));
  assert.equal(js.body.passed, 2);
});


// ---------- every language runs through a Judge0 server ----------
const { startMockJudge0 } = require("./mockJudge0");
const judge0 = require("../services/judge0");

async function withJudge(fn) {
  const mock = await startMockJudge0();
  const before = process.env.JUDGE0_URL;
  process.env.JUDGE0_URL = mock.url;
  judge0.reset();
  try {
    await fn(mock);
  } finally {
    if (before === undefined) delete process.env.JUDGE0_URL;
    else process.env.JUDGE0_URL = before;
    judge0.reset();
    await mock.stop();
  }
}
const runCodeReq = (slug, body) => request(app).post(`/api/assessments/shared/${slug}/run-code`).send(body);

test("judge0 attempt: start tells the page which languages can be run", async () => {
  await withJudge(async () => {
    const { slug } = await codeSetup();
    const s = await start(slug);
    assert.ok(s.body.assessment.runLanguages.includes("javascript"));
    assert.ok(s.body.assessment.runLanguages.includes("python"));
    assert.ok(s.body.assessment.runLanguages.includes("java"));
    assert.equal(s.body.assessment.runLanguages.includes("swift"), false);
  });
});

test("judge0 attempt: a Python answer is run on every test and marked automatically", async () => {
  await withJudge(async () => {
    const ctx = await codeSetup();
    const { res } = await take(ctx.slug, (id) => [
      { questionId: id("Double the number"), answer: "n = int(input())\nprint(n * 2)", language: "python" },
      { questionId: id("Pick B"), answer: "B" },
    ]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const v = await seen(ctx, res);
    const row = v.review.find((r) => r.type === "coding");
    assert.equal(row.language, "python");
    assert.deepEqual(row.codeRun, { passed: 3, total: 3 });
    assert.equal(row.awarded, 6);
    assert.equal(v.pendingCount, 0);
    assert.equal(v.score, 8);
  });
});

test("judge0 attempt: Java that doesn't compile scores zero on the tests and says so", async () => {
  await withJudge(async (mock) => {
    const ctx = await codeSetup();
    const { res } = await take(ctx.slug, (id) => [
      { questionId: id("Double the number"), answer: "COMPILE_ERR", language: "java" },
      { questionId: id("Pick B"), answer: "B" },
    ]);
    const v = await seen(ctx, res);
    const row = v.review.find((r) => r.type === "coding");
    assert.deepEqual(row.codeRun, { passed: 0, total: 3 });
    assert.equal(row.awarded, 0);
    assert.equal(mock.seen.bodies.length, 1, "compiled once, not once per test");
  });
});

test("judge0 attempt: if the code runner is down, a Python answer waits for the teacher instead of failing", async () => {
  const ctx = await codeSetup();
  const before = process.env.JUDGE0_URL;
  process.env.JUDGE0_URL = "http://127.0.0.1:1";
  judge0.reset();
  try {
    const { res } = await take(ctx.slug, (id) => [
      { questionId: id("Double the number"), answer: "print(1)", language: "python" },
      { questionId: id("Pick B"), answer: "B" },
    ]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const v = await seen(ctx, res);
    assert.equal(v.review.find((r) => r.type === "coding").status, "pending");
    assert.equal(v.pendingCount, 1);
  } finally {
    if (before === undefined) delete process.env.JUDGE0_URL;
    else process.env.JUDGE0_URL = before;
    judge0.reset();
  }
});

test("judge0 attempt: 'Run on examples' and a free 'Run' show output and errors for any language", async () => {
  await withJudge(async () => {
    const { slug } = await codeSetup();
    const s = await start(slug);
    const codeId = qid(s, "Double the number");
    const token = s.body.attemptToken;

    const ex = await runCodeReq(slug, { attemptToken: token, questionId: codeId, code: "print(int(input())*2)", language: "python" });
    assert.equal(ex.status, 200, JSON.stringify(ex.body));
    assert.equal(ex.body.passed, 2);
    assert.equal(ex.body.total, 2);

    const broken = await runCodeReq(slug, { attemptToken: token, questionId: codeId, code: "COMPILE_ERR", language: "java" });
    assert.equal(broken.status, 200);
    assert.equal(broken.body.results[0].reason, "compile");
    assert.match(broken.body.results[0].message, /expected/);

    const free = await runCodeReq(slug, { attemptToken: token, questionId: codeId, code: "print(int(input())*2)", language: "python", custom: true, stdin: "50" });
    assert.equal(free.status, 200, JSON.stringify(free.body));
    assert.deepEqual({ custom: free.body.custom, ok: free.body.ok, stdout: free.body.stdout }, { custom: true, ok: true, stdout: "100\n" });

    const crash = await runCodeReq(slug, { attemptToken: token, questionId: codeId, code: "RUNTIME_ERR", language: "python", custom: true, stdin: "" });
    assert.equal(crash.body.ok, false);
    assert.match(crash.body.message, /ZeroDivisionError/);

    const swift = await runCodeReq(slug, { attemptToken: token, questionId: codeId, code: "print(1)", language: "swift", custom: true, stdin: "" });
    assert.equal(swift.status, 400);
    assert.match(swift.body.message, /Swift/);
  });
});

test("judge0 attempt: a free Run in JavaScript works without any Judge0 and shows the error line", async () => {
  const { slug } = await codeSetup();
  const s = await start(slug);
  const codeId = qid(s, "Double the number");
  const r = await runCodeReq(slug, { attemptToken: s.body.attemptToken, questionId: codeId, code: "console.log(1);\nnull.x", language: "javascript", custom: true, stdin: "" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, false);
  assert.match(r.body.message, /TypeError/);
  assert.match(r.body.message, /line 2/);
});
