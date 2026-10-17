const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const emailService = require("../services/emailService");
const { buildMarksheetPDF } = require("../services/marksheetService");
const scoring = require("../services/attemptScoring");

const questions = () => [
  { text: "Pick B", type: "mcq", options: ["A", "B", "C"], correctAnswer: "B", marks: 2, section: "S" },
  { text: "Explain recursion", type: "short", options: [], correctAnswer: "calls itself", marks: 4, section: "S" },
];

// 1x1 transparent PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function setup({ share = {}, branding } = {}) {
  const { token } = makeUser();
  const save = await request(app)
    .post("/api/assessments/save")
    .set(auth(token))
    .send({ assessment: samplePayload({ topic: "Marksheet Topic", questions: questions(), totalQuestions: 2, totalDurationMinutes: 20, ...(branding ? { branding } : {}) }) });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  const id = save.body.assessmentId;
  const shared = await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send(share);
  return { token, id, slug: shared.body.shareSlug };
}

async function take(slug, email = "stu@example.com", bearer) {
  const s = await request(app).post(`/api/assessments/shared/${slug}/start`).send({ respondentEmail: email });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const q = s.body.assessment.questions.find((x) => x.text === "Pick B");
  let r = request(app).post(`/api/assessments/shared/${slug}/submit`);
  if (bearer) r = r.set(auth(bearer));
  const res = await r.send({ respondentName: "Stu Dent", respondentEmail: email, attemptToken: s.body.attemptToken, answers: [{ questionId: q._id, answer: "B" }] });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res;
}

const attemptIdOf = (res) => res.body.receipt.split(".")[1];

// The teacher finalizes an attempt; a student can read their result only after this.
async function finalize(ctx, res) {
  const f = await request(app).post(`/api/assessments/${ctx.id}/attempts/${attemptIdOf(res)}/finalize`).set(auth(ctx.token));
  assert.equal(f.status, 200, JSON.stringify(f.body));
}
const resultOf = (slug, res) => request(app).get(`/api/assessments/shared/${slug}/result/${attemptIdOf(res)}`);

const binary = (res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};
const getPdf = (req) => req.buffer(true).parse(binary);

function captureMail() {
  const sent = [];
  const original = emailService.sendMarksheetEmail;
  emailService.sendMarksheetEmail = async (m) => {
    sent.push(m);
    return { delivered: true, mode: "test" };
  };
  return { sent, restore: () => (emailService.sendMarksheetEmail = original) };
}

test("the PDF builder returns a real PDF, with or without a logo and table", async () => {
  const perQuestion = scoring.gradeAttempt({
    questions: [{ _id: "q1", type: "mcq", correctAnswer: "B", marks: 2 }],
    answers: [{ questionId: "q1", answer: "B" }],
  });
  const summary = scoring.summarize(perQuestion);
  const base = { assessment: { topic: "T", branding: { instituteName: "Inst", logo: PNG } }, attempt: { respondentName: "A", submittedAt: new Date().toISOString(), durationSeconds: 75 }, summary, perQuestion };
  for (const detail of [true, false]) {
    const buf = await buildMarksheetPDF({ ...base, detail });
    assert.equal(buf.slice(0, 5).toString(), "%PDF-");
    assert.ok(buf.length > 1000);
  }
  const plain = await buildMarksheetPDF({ ...base, assessment: { topic: "T" } });
  assert.equal(plain.slice(0, 5).toString(), "%PDF-");
});

test("owner downloads a student's marksheet; strangers and other owners cannot", async () => {
  const { token, id, slug } = await setup({ branding: { instituteName: "Test Institute", examTitle: "Midterm", logo: PNG } });
  await take(slug);
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const attemptId = list.body.attempts[0]._id;

  const pdf = await getPdf(request(app).get(`/api/assessments/${id}/attempts/${attemptId}/marksheet.pdf`).set(auth(token)));
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers["content-type"], /application\/pdf/);
  assert.match(pdf.headers["content-disposition"], /marksheet-Stu-Dent\.pdf/);
  assert.equal(pdf.body.slice(0, 5).toString(), "%PDF-");

  const noAuth = await request(app).get(`/api/assessments/${id}/attempts/${attemptId}/marksheet.pdf`);
  assert.equal(noAuth.status, 401);
  const other = makeUser();
  const notMine = await request(app).get(`/api/assessments/${id}/attempts/${attemptId}/marksheet.pdf`).set(auth(other.token));
  assert.equal(notMine.status, 404);
  const missing = await request(app).get(`/api/assessments/${id}/attempts/nope/marksheet.pdf`).set(auth(token));
  assert.equal(missing.status, 404);
});

test("owner can e-mail the marksheet; a second press within a minute is refused", async () => {
  const ctx = await setup();
  const { token, id, slug } = ctx;
  const done = await take(slug, "stu@example.com");
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const attemptId = list.body.attempts[0]._id;

  const mail = captureMail();
  try {
    // not finalized yet: nothing may be sent to the student
    const early = await request(app).post(`/api/assessments/${id}/attempts/${attemptId}/marksheet/email`).set(auth(token));
    assert.equal(early.status, 409);
    assert.equal(mail.sent.length, 0);
    await finalize(ctx, done);

    const first = await request(app).post(`/api/assessments/${id}/attempts/${attemptId}/marksheet/email`).set(auth(token));
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.sent, true);
    assert.equal(mail.sent.length, 1);
    const m = mail.sent[0];
    assert.equal(m.to, "stu@example.com");
    assert.equal(m.score, 2);
    assert.equal(m.totalMarks, 6);
    assert.equal(m.pending, false);
    assert.equal(m.pdf.slice(0, 5).toString(), "%PDF-");
    assert.match(m.filename, /\.pdf$/);

    const again = await request(app).post(`/api/assessments/${id}/attempts/${attemptId}/marksheet/email`).set(auth(token));
    assert.equal(again.status, 429);
    assert.equal(mail.sent.length, 1);
  } finally {
    mail.restore();
  }
});

test("a student with no email cannot be mailed", async () => {
  const ctx = await setup();
  const { token, id, slug } = ctx;
  await finalize(ctx, await take(slug, ""));
  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  const mail = captureMail();
  try {
    const res = await request(app).post(`/api/assessments/${id}/attempts/${list.body.attempts[0]._id}/marksheet/email`).set(auth(token));
    assert.equal(res.status, 400);
    assert.equal(mail.sent.length, 0);
  } finally {
    mail.restore();
  }
});

test("a guest gets a download pass on submit and it only opens their own marksheet", async () => {
  const ctx = await setup();
  const { slug } = ctx;
  const submitted = await take(slug);
  // a submission carries no download pass, and nothing opens before the teacher finalizes
  assert.equal(submitted.body.marksheetToken, undefined);
  const waiting = await resultOf(slug, submitted);
  assert.equal(waiting.body.status, "pending");
  assert.equal(waiting.body.marksheetToken, undefined);
  await finalize(ctx, submitted);
  const done = await resultOf(slug, submitted);
  assert.ok(done.body.marksheetToken);

  const ok = await getPdf(request(app).get(`/api/assessments/shared/${slug}/marksheet.pdf`).query({ token: done.body.marksheetToken }));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.slice(0, 5).toString(), "%PDF-");

  const none = await request(app).get(`/api/assessments/shared/${slug}/marksheet.pdf`);
  assert.equal(none.status, 403);
  const junk = await request(app).get(`/api/assessments/shared/${slug}/marksheet.pdf`).query({ token: "abc.def.ghi" });
  assert.equal(junk.status, 403);

  // A pass for one paper does not open another paper.
  const second = await setup();
  const wrong = await request(app).get(`/api/assessments/shared/${second.slug}/marksheet.pdf`).query({ token: done.body.marksheetToken });
  assert.equal(wrong.status, 403);

  // The attempt token (used while taking the test) is not a download pass.
  const s = await request(app).post(`/api/assessments/shared/${slug}/start`).send({ respondentEmail: "x@example.com" });
  const asAttempt = await request(app).get(`/api/assessments/shared/${slug}/marksheet.pdf`).query({ token: s.body.attemptToken });
  assert.equal(asAttempt.status, 403);
});

test("the guest can ask for the marksheet by e-mail, sent only to the address they gave", async () => {
  const ctx = await setup();
  const { slug } = ctx;
  const submitted = await take(slug, "me@example.com");
  await finalize(ctx, submitted);
  const done = await resultOf(slug, submitted);
  const mail = captureMail();
  try {
    const res = await request(app).post(`/api/assessments/shared/${slug}/marksheet/email`).send({ token: done.body.marksheetToken, to: "evil@example.com" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0].to, "me@example.com");
  } finally {
    mail.restore();
  }
});

test("with auto-mail on, the marksheet goes out when the teacher finalizes, not on submit; off by default", async () => {
  const off = await setup();
  const mail = captureMail();
  try {
    const a = await take(off.slug, "off@example.com");
    await finalize(off, a);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(mail.sent.length, 0);

    const on = await setup({ share: { emailMarksheet: true } });
    const b = await take(on.slug, "on@example.com");
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mail.sent.length, 0); // submitted, but not finalized: nothing sent
    await finalize(on, b);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0].to, "on@example.com");
  } finally {
    mail.restore();
  }
});

test("a logged-in student downloads only their own marksheet", async () => {
  const ctx = await setup();
  const { slug } = ctx;
  const student = makeUser("student");
  const done = await take(slug, "me@example.com", student.token);
  const mine = await request(app).get("/api/my-attempts").set(auth(student.token));
  const attemptId = mine.body.attempts[0]._id;

  // before finalizing the student has no marksheet
  assert.equal(mine.body.attempts[0].resultsPending, true);
  assert.equal((await request(app).get(`/api/my-attempts/${attemptId}/marksheet.pdf`).set(auth(student.token))).status, 403);
  await finalize(ctx, done);

  const ok = await getPdf(request(app).get(`/api/my-attempts/${attemptId}/marksheet.pdf`).set(auth(student.token)));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.slice(0, 5).toString(), "%PDF-");

  const other = makeUser("student");
  const denied = await request(app).get(`/api/my-attempts/${attemptId}/marksheet.pdf`).set(auth(other.token));
  assert.equal(denied.status, 404);
  const anon = await request(app).get(`/api/my-attempts/${attemptId}/marksheet.pdf`);
  assert.equal(anon.status, 401);
});
