/**
 * The whole app running on the MongoDB backend (with an in-memory stand-in
 * for the driver): a teacher saves and shares a paper, students submit, the
 * marksheet is made - then the "server restarts" and everything is still there.
 */
// Order matters: the app loads its data layer the first time anything requires
// it, so the MongoDB stand-in is put in place BEFORE the shared helpers (which
// load the app) are required.
const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "aas-mongo-"));
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createMongoBackend } = require("../data/mongoStore");
const { DATA_DIR, DATA_FILE } = require("../data/paths");

// ---- stand-in for the driver (same as mongostore.test.js) ----
const data = new Map();
const col = (name) => {
  if (!data.has(name)) data.set(name, new Map());
  return {
    find: () => ({ toArray: async () => [...data.get(name).values()].map((d) => JSON.parse(JSON.stringify(d))) }),
    bulkWrite: async (ops) => {
      for (const op of ops) {
        if (op.replaceOne) data.get(name).set(op.replaceOne.filter._id, JSON.parse(JSON.stringify(op.replaceOne.replacement)));
        if (op.deleteOne) data.get(name).delete(op.deleteOne.filter._id);
      }
    },
  };
};
const db = { collection: col };

// Make the app use the MongoDB backend instead of the JSON file.
const core = createMongoBackend({ db, flushMs: 5, log: { error() {} } });
const backend = { ...core, describe: () => "MongoDB (test)", close: async () => core.flush() };
const indexPath = require.resolve("../data/index.js");
require.cache[indexPath] = {
  id: indexPath,
  filename: indexPath,
  loaded: true,
  exports: { Collection: core.Collection, backend, DATA_DIR, DATA_FILE },
};

const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const { Users } = require("../models");

test("full flow on MongoDB, then a restart that still has the data", async () => {
  await backend.init();
  const { token } = makeUser();

  const save = await request(app)
    .post("/api/assessments/save")
    .set(auth(token))
    .send({
      assessment: samplePayload({
        topic: "Mongo Topic",
        questions: [{ text: "Pick B", type: "mcq", options: ["A", "B"], correctAnswer: "B", marks: 2, section: "S" }],
        totalQuestions: 1,
        totalDurationMinutes: 10,
      }),
    });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  const id = save.body.assessmentId;
  const shared = await request(app).post(`/api/assessments/${id}/share`).set(auth(token)).send({});
  const slug = shared.body.shareSlug;

  // 30 students submit at the same time
  const results = await Promise.all(
    Array.from({ length: 30 }, async (_, i) => {
      const s = await request(app).post(`/api/assessments/shared/${slug}/start`).send({ respondentEmail: `s${i}@example.com` });
      const q = s.body.assessment.questions[0];
      return request(app)
        .post(`/api/assessments/shared/${slug}/submit`)
        .send({ respondentName: `Student ${i}`, respondentEmail: `s${i}@example.com`, attemptToken: s.body.attemptToken, answers: [{ questionId: q._id, answer: i % 2 ? "B" : "A" }] });
    })
  );
  assert.ok(results.every((r) => r.status === 200), results.map((r) => r.status).join(","));

  const list = await request(app).get(`/api/assessments/${id}/attempts`).set(auth(token));
  assert.equal(list.body.attempts.length, 30);

  const pdf = await request(app)
    .get(`/api/assessments/${id}/attempts/${list.body.attempts[0]._id}/marksheet.pdf`)
    .set(auth(token))
    .buffer(true)
    .parse((res, cb) => {
      const c = [];
      res.on("data", (d) => c.push(d));
      res.on("end", () => cb(null, Buffer.concat(c)));
    });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.slice(0, 5).toString(), "%PDF-");

  await backend.flush();
  assert.equal(backend.pendingCount(), 0);

  // "Restart": a brand-new backend reading only what is in the database.
  const reborn = createMongoBackend({ db, log: { error() {} } });
  const A = new reborn.Collection("assessments");
  const U = new reborn.Collection("users");
  await reborn.init();
  assert.equal(U.count() >= 1, true);
  assert.equal(Users.constructor, core.Collection, "the app really is using the MongoDB store");
  const stored = A.findById(id);
  assert.equal(stored.topic, "Mongo Topic");
  assert.equal(stored.attempts.length, 30, "no submission was lost");
  assert.equal(stored.attempts.filter((a) => a.score === 2).length, 15);
});

test("the admin backup works on MongoDB too", async () => {
  const admin = makeUser("super_admin");
  await backend.flush();
  const res = await request(app).get("/api/admin/backup").set(auth(admin.token));
  assert.equal(res.status, 200);
  const parsed = JSON.parse(res.text);
  assert.ok(Array.isArray(parsed.users) && parsed.users.length >= 1);
  assert.ok(Array.isArray(parsed.assessments));
});
