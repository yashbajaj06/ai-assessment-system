const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const { Assessments } = require("../models");
const attemptToken = require("../utils/attemptToken");
const draftStore = require("../services/draftStore");

const questions = () => [
  { text: "Pick B", type: "mcq", options: ["A", "B", "C"], correctAnswer: "B", marks: 2, section: "S" },
  { text: "Explain recursion", type: "short", options: [], correctAnswer: "calls itself", marks: 4, section: "S" },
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
];

async function setup({ share = {}, qs = questions(), duration = 30 } = {}) {
  const { token, user } = makeUser();
  const save = await request(app)
    .post("/api/assessments/save")
    .set(auth(token))
    .send({ assessment: samplePayload({ topic: "Autosave Topic", questions: qs, totalQuestions: qs.length, totalDurationMinutes: duration, negativeMarking: { enabled: false, value: 0 } }) });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  const id = save.body.assessmentId;
  const shared = await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send(share);
  return { token, user, id, slug: shared.body.shareSlug };
}

const start = (slug, body = {}, who) => {
  const r = request(app).post(`/api/assessments/shared/${slug}/start`).send(body);
  return who ? r.set(auth(who.token)) : r;
};
const submit = (slug, body, who) => {
  const r = request(app).post(`/api/assessments/shared/${slug}/submit`).send(body);
  return who ? r.set(auth(who.token)) : r;
};
const draft = (slug, body, who) => {
  const r = request(app).put(`/api/assessments/shared/${slug}/draft`).send(body);
  return who ? r.set(auth(who.token)) : r;
};
const qid = (s, text) => s.body.assessment.questions.find((q) => q.text === text)._id;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// The store refuses a second save of the same attempt within a second.
const later = () => wait(1100);

// ======================= server auto-save =======================
test("a draft is saved and comes back on a refresh with the attempt's own token", async () => {
  const { slug } = await setup();
  const s = await start(slug);
  assert.equal(s.body.draft, null);

  const a = qid(s, "Pick B");
  const b = qid(s, "Explain recursion");
  const saved = await draft(slug, { attemptToken: s.body.attemptToken, answers: [{ questionId: a, answer: "B" }, { questionId: b, answer: "half an answ" }], tabSwitches: 2, awaySeconds: 30 });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.ok(saved.body.savedAt > 0);

  const back = await start(slug, { resumeToken: s.body.attemptToken });
  assert.deepEqual(back.body.draft.answers, { [a]: "B", [b]: "half an answ" });
  assert.equal(back.body.draft.tabSwitches, 2);
  assert.equal(back.body.draft.awaySeconds, 30);
  assert.ok(back.body.secondsLeft <= s.body.secondsLeft);
});

test("a logged-in student gets their draft back on another device, with no token", async () => {
  const { slug } = await setup();
  const student = makeUser();
  const s = await start(slug, {}, student);
  const a = qid(s, "Pick B");
  await draft(slug, { attemptToken: s.body.attemptToken, answers: [{ questionId: a, answer: "C" }] }, student);

  // a new phone: no resume token, just the account
  const other = await start(slug, {}, student);
  assert.equal(other.status, 200);
  assert.deepEqual(other.body.draft.answers, { [a]: "C" });
  assert.equal(attemptToken.verify(other.body.attemptToken).sid, attemptToken.verify(s.body.attemptToken).sid, "same attempt, same clock");
});

test("typing someone's email is not enough to read their draft", async () => {
  const { slug } = await setup();
  const victim = makeUser();
  const s = await start(slug, {}, victim); // uses the account email
  const a = qid(s, "Pick B");
  await draft(slug, { attemptToken: s.body.attemptToken, answers: [{ questionId: a, answer: "B" }] }, victim);

  const peek = await start(slug, { respondentEmail: victim.user.email }); // a classmate, logged out
  assert.equal(peek.status, 200);
  assert.equal(peek.body.draft, null);

  const other = makeUser();
  const peek2 = await start(slug, { respondentEmail: victim.user.email }, other); // logged in as someone else
  assert.equal(peek2.body.draft, null);
});

test("a guest with only an email keeps their clock but not their answers on a new device", async () => {
  const { slug } = await setup();
  const s = await start(slug, { respondentEmail: "guest@example.com" });
  await draft(slug, { attemptToken: s.body.attemptToken, answers: [{ questionId: qid(s, "Pick B"), answer: "B" }] });
  const again = await start(slug, { respondentEmail: "guest@example.com" });
  assert.equal(attemptToken.verify(again.body.attemptToken).sid, attemptToken.verify(s.body.attemptToken).sid);
  assert.equal(again.body.draft, null);
});

test("saving needs a genuine, current attempt token for this assessment", async () => {
  const a = await setup();
  const b = await setup();
  const good = (await start(a.slug)).body.attemptToken;
  const forged = good.slice(0, -3) + "abc";
  for (const t of [undefined, "", "junk", forged]) {
    assert.equal((await draft(a.slug, { attemptToken: t, answers: [] })).status, 400, String(t));
  }
  const other = (await start(b.slug)).body.attemptToken;
  assert.equal((await draft(a.slug, { attemptToken: other, answers: [] })).status, 400, "another assessment's token");
  assert.equal((await draft("nope", { attemptToken: good, answers: [] })).status, 404);
});

test("no saving after the time limit or after submitting", async () => {
  const { slug, id } = await setup();
  const expired = attemptToken.issue({ sid: "old-sid", assessmentId: id, startedAt: Date.now() - 40 * 60000, durationMinutes: 30 });
  assert.equal((await draft(slug, { attemptToken: expired, answers: [] })).status, 403);

  const s = await start(slug);
  assert.equal((await submit(slug, { attemptToken: s.body.attemptToken, answers: [] })).status, 200);
  assert.equal((await draft(slug, { attemptToken: s.body.attemptToken, answers: [] })).status, 409);
});

test("submitting removes the draft", async () => {
  const { slug } = await setup();
  const s = await start(slug);
  await draft(slug, { attemptToken: s.body.attemptToken, answers: [{ questionId: qid(s, "Pick B"), answer: "B" }] });
  const sid = attemptToken.verify(s.body.attemptToken).sid;
  assert.ok(draftStore.get(sid));
  await submit(slug, { attemptToken: s.body.attemptToken, answers: [] });
  assert.equal(draftStore.get(sid), null);
});

test("draft answers are cleaned like real ones; saving too fast is refused", async () => {
  const { slug } = await setup();
  const s = await start(slug);
  const b = qid(s, "Explain recursion");
  const r = await draft(slug, {
    attemptToken: s.body.attemptToken,
    answers: [{ questionId: "nope", answer: "x" }, null, { questionId: b, answer: 5 }, { questionId: qid(s, "Pick B"), answer: "y".repeat(20000) }],
    tabSwitches: 99999,
  });
  assert.equal(r.status, 200);
  const sid = attemptToken.verify(s.body.attemptToken).sid;
  const stored = draftStore.get(sid);
  assert.equal(stored.answers.length, 1);
  assert.equal(stored.answers[0].answer.length, 10000);
  assert.equal(stored.tabSwitches, 999);

  const fast = await draft(slug, { attemptToken: s.body.attemptToken, answers: [] });
  assert.equal(fast.status, 429);
  await later();
  assert.equal((await draft(slug, { attemptToken: s.body.attemptToken, answers: [] })).status, 200);
});

test("a draft for a question removed since is not sent back", async () => {
  const { slug, id } = await setup();
  const s = await start(slug);
  const a = qid(s, "Pick B");
  const b = qid(s, "Explain recursion");
  await draft(slug, { attemptToken: s.body.attemptToken, answers: [{ questionId: a, answer: "B" }, { questionId: b, answer: "text" }] });
  const { Questions } = require("../models");
  Questions.update(a, { moderation: { status: "removed" } });
  const back = await start(slug, { resumeToken: s.body.attemptToken });
  assert.deepEqual(back.body.draft.answers, { [b]: "text" });
  assert.ok(id);
});

// ---------- the store itself ----------
function tempStore(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drafts-"));
  return { dir, store: draftStore.createDraftStore({ dir, flushMs: 20, ...opts }) };
}
const sample = (sid, extra = {}) => ({ sid, assessmentId: "a1", userId: null, startedAt: 1, dur: 30, answers: [{ questionId: "q", answer: "x" }], tabSwitches: 0, awaySeconds: 0, ...extra });

test("drafts survive a restart because they are flushed to their own file", async () => {
  const { dir, store } = tempStore();
  store.save(sample("s1"));
  store.save(sample("s2"));
  await wait(80); // the delayed write
  assert.ok(fs.existsSync(path.join(dir, "drafts.json")));
  const reborn = draftStore.createDraftStore({ dir });
  assert.equal(reborn.size(), 2);
  assert.equal(reborn.get("s1").answers[0].answer, "x");
});

test("many quick saves cause very few disk writes, and flushNow writes immediately", async () => {
  const { dir, store } = tempStore({ flushMs: 60, minGapMs: 0 });
  const file = path.join(dir, "drafts.json");
  for (let i = 0; i < 200; i += 1) store.save(sample("s1", { answers: [{ questionId: "q", answer: String(i) }] }));
  assert.equal(fs.existsSync(file), false, "nothing written yet - the write is delayed");
  store.flushNow();
  assert.equal(JSON.parse(fs.readFileSync(file, "utf-8"))[0].answers[0].answer, "199");
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")).length, 0, "no temp files left behind");
});

test("old drafts expire and the store is capped", () => {
  const { store } = tempStore({ ttlMs: 1000, maxEntries: 3, minGapMs: 0 });
  store.save(sample("old"), 1000);
  assert.ok(store.get("old", 1500));
  assert.equal(store.get("old", 2500), null, "expired");
  for (const n of ["a", "b", "c", "d", "e"]) store.save(sample(n), 5000);
  assert.equal(store.size(), 3);
  assert.equal(store.get("a", 5001), null, "the oldest were dropped");
  assert.ok(store.get("e", 5001));
});

test("a corrupt or missing drafts file just means no drafts", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drafts-"));
  fs.writeFileSync(path.join(dir, "drafts.json"), "{not json");
  assert.equal(draftStore.createDraftStore({ dir }).size(), 0);
  assert.equal(draftStore.createDraftStore({ dir: path.join(dir, "missing") }).size(), 0);
});

// ======================= Run my code =======================
const run = (slug, body) => request(app).post(`/api/assessments/shared/${slug}/run-code`).send(body);
const DOUBLE = "console.log(Number(input) * 2)";

async function started(slug) {
  const s = await start(slug);
  return { token: s.body.attemptToken, code: qid(s, "Double the number"), pick: qid(s, "Pick B") };
}

test("run my code shows each visible example, passing or failing, and never the hidden test", async () => {
  const { slug } = await setup();
  const { token, code } = await started(slug);

  const good = await run(slug, { attemptToken: token, questionId: code, code: DOUBLE });
  assert.equal(good.status, 200, JSON.stringify(good.body));
  assert.equal(good.body.total, 2);
  assert.equal(good.body.passed, 2);
  assert.deepEqual(good.body.results.map((r) => [r.input, r.expectedOutput, r.passed, r.actual.trim()]), [["2", "4", true, "4"], ["5", "10", true, "10"]]);

  const bad = await run(slug, { attemptToken: token, questionId: code, code: "console.log(Number(input) + 1)" });
  assert.equal(bad.body.passed, 0);
  assert.equal(bad.body.results[0].actual.trim(), "3", "the student sees what their code printed");

  for (const r of [good, bad]) {
    const text = JSON.stringify(r.body);
    for (const secret of ["7777", "15554", "print n*2", "hidden"]) assert.equal(text.includes(secret), false, secret);
  }
});

test("run my code shows the error with its line and survives a loop", async () => {
  const { slug } = await setup();
  const { token, code } = await started(slug);
  const syntax = await run(slug, { attemptToken: token, questionId: code, code: "this is not js" });
  assert.equal(syntax.status, 200);
  assert.equal(syntax.body.results[0].reason, "error");
  assert.match(syntax.body.results[0].message, /SyntaxError/);
  assert.match(syntax.body.results[0].message, /line 1/, "tells the student which line");
  assert.equal(JSON.stringify(syntax.body).includes("node:internal"), false, "no stack traces");

  const loop = await run(slug, { attemptToken: token, questionId: code, code: 'if (input.trim() === "2") { while (true) {} } console.log(Number(input) * 2)' });
  assert.equal(loop.body.results[0].reason, "timeout");
  assert.equal(loop.body.results[1].passed, true);
});

test("run my code never marks or saves anything", async () => {
  const { slug, id } = await setup();
  const { token, code } = await started(slug);
  await run(slug, { attemptToken: token, questionId: code, code: DOUBLE });
  assert.equal((Assessments.findById(id).attempts || []).length, 0);
  const sid = attemptToken.verify(token).sid;
  assert.equal(draftStore.get(sid), null);
});

test("run my code needs a live attempt token and a runnable coding question", async () => {
  const { slug, id } = await setup();
  const { token, code, pick } = await started(slug);

  assert.equal((await run(slug, { attemptToken: "junk", questionId: code, code: DOUBLE })).status, 400);
  assert.equal((await run("nope", { attemptToken: token, questionId: code, code: DOUBLE })).status, 404);
  const expired = attemptToken.issue({ sid: "x1", assessmentId: id, startedAt: Date.now() - 40 * 60000, durationMinutes: 30 });
  assert.equal((await run(slug, { attemptToken: expired, questionId: code, code: DOUBLE })).status, 403);

  assert.equal((await run(slug, { attemptToken: token, questionId: pick, code: DOUBLE })).status, 400, "not a coding question");
  assert.equal((await run(slug, { attemptToken: token, questionId: "nope", code: DOUBLE })).status, 400);
  for (const c of [undefined, 5, "", "   ", "x".repeat(10001)]) {
    assert.equal((await run(slug, { attemptToken: token, questionId: code, code: c })).status, 400, String(c).slice(0, 10));
  }

  const done = await start(slug);
  await submit(slug, { attemptToken: done.body.attemptToken, answers: [] });
  assert.equal((await run(slug, { attemptToken: done.body.attemptToken, questionId: code, code: DOUBLE })).status, 409, "already submitted");
});

test("a coding question with only hidden tests, or none, has nothing to run", async () => {
  const hiddenOnly = [{ text: "Hidden only", type: "coding", options: [], correctAnswer: "x", marks: 2, section: "S", testCases: [{ input: "1", expectedOutput: "2", hidden: true }] },
    { text: "No tests", type: "coding", options: [], correctAnswer: "x", marks: 2, section: "S" }];
  const { slug } = await setup({ qs: hiddenOnly });
  const s = await start(slug);
  for (const text of ["Hidden only", "No tests"]) {
    const r = await run(slug, { attemptToken: s.body.attemptToken, questionId: qid(s, text), code: DOUBLE });
    assert.equal(r.status, 400, text);
  }
});

test("test runs are capped per attempt, and only one runs at a time", async () => {
  const { slug } = await setup();
  const { token, code } = await started(slug);
  // two at once: one is turned away
  const [a, b] = await Promise.all([run(slug, { attemptToken: token, questionId: code, code: DOUBLE }), run(slug, { attemptToken: token, questionId: code, code: DOUBLE })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 429]);
  const used = a.status === 200 ? a : b;
  assert.equal(used.body.runsLeft, 39);

  let last;
  for (let i = 0; i < 40; i += 1) last = await run(slug, { attemptToken: token, questionId: code, code: "console.log(1)" });
  assert.equal(last.status, 429);
  assert.match(last.body.message, /used all 40/);
  // a different attempt still has its own allowance
  const other = await started(slug);
  assert.equal((await run(slug, { attemptToken: other.token, questionId: other.code, code: DOUBLE })).status, 200);
});

test("if the sandbox is unavailable the student is told they can still submit", async () => {
  const runner = require("../services/codeRunner");
  const original = runner.runExamples;
  runner.runExamples = async () => ({ error: "sandbox unavailable" });
  try {
    const { slug } = await setup();
    const { token, code } = await started(slug);
    const r = await run(slug, { attemptToken: token, questionId: code, code: DOUBLE });
    assert.equal(r.status, 503);
    assert.match(r.body.message, /still submit/);
  } finally {
    runner.runExamples = original;
  }
});

test("the real marking on submit is unchanged by test runs (hidden tests still count)", async () => {
  const ctx = await setup();
  const { slug } = ctx;
  const { token, code } = await started(slug);
  await run(slug, { attemptToken: token, questionId: code, code: DOUBLE });
  const cheat = 'const n = Number(input); console.log(n === 2 ? 4 : n === 5 ? 10 : 0)'; // passes both visible examples
  const preview = await run(slug, { attemptToken: token, questionId: code, code: cheat });
  assert.equal(preview.body.passed, 2);
  const res = await submit(slug, { attemptToken: token, answers: [{ questionId: code, answer: cheat }] });
  const seen = await request(app).get(`/api/assessments/${ctx.id}/attempts/${res.body.receipt.split(".")[1]}`).set(auth(ctx.token));
  assert.equal(seen.body.questions.find((r) => r.type === "coding").codeRun.passed, 2);
  assert.equal(seen.body.questions.find((r) => r.type === "coding").codeRun.total, 3);
});
