const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const settings = require("../services/settingsService");
const { DATA_FILE } = require("../data/jsonStore");

const admin = makeUser("super_admin");
const normal = makeUser("user");

const put = (body, who = admin) => request(app).put("/api/admin/settings").set(auth(who.token)).send(body);
const reset = () =>
  put({ maxQuestionsPerRequest: 100, maxSectionsPerRequest: 6, allowedCategories: ["technical", "non-technical"] });

beforeEach(async () => {
  await reset();
});

test("defaults are served until an admin changes something", async () => {
  const res = await request(app).get("/api/admin/settings").set(auth(admin.token));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.defaults, settings.DEFAULTS);
});

test("settings are admin-only", async () => {
  assert.equal((await request(app).get("/api/admin/settings")).status, 401);
  assert.equal((await request(app).get("/api/admin/settings").set(auth(normal.token))).status, 403);
  assert.equal((await put({ maxQuestionsPerRequest: 5 }, normal)).status, 403);
});

test("saving persists to the database file (survives a restart)", async () => {
  const res = await put({ maxQuestionsPerRequest: 12, maxSectionsPerRequest: 2, allowedCategories: ["technical"] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.defaults, { maxQuestionsPerRequest: 12, maxSectionsPerRequest: 2, allowedCategories: ["technical"] });

  const onDisk = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  const doc = onDisk.settings.find((s) => s.key === "platform");
  assert.equal(doc.values.maxQuestionsPerRequest, 12);
  assert.equal(doc.updatedBy, admin.user._id);
  assert.equal(onDisk.settings.length, 1, "updates must overwrite, not pile up");
});

test("partial updates keep the other values", async () => {
  await put({ maxQuestionsPerRequest: 30 });
  const res = await put({ maxSectionsPerRequest: 3 });
  assert.equal(res.body.defaults.maxQuestionsPerRequest, 30);
  assert.equal(res.body.defaults.maxSectionsPerRequest, 3);
});

test("invalid values are rejected and nothing changes", async () => {
  const before = settings.getSettings();
  const bad = [
    { maxQuestionsPerRequest: 0 },
    { maxQuestionsPerRequest: 151 },
    { maxQuestionsPerRequest: 10.5 },
    { maxQuestionsPerRequest: "20" },
    { maxSectionsPerRequest: 21 },
    { allowedCategories: [] },
    { allowedCategories: ["technical", "technical"] },
    { allowedCategories: ["coding"] },
    { allowedCategories: "technical" },
    {},
    { somethingElse: 1 },
  ];
  for (const body of bad) {
    const res = await put(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(res.body.message);
  }
  assert.deepEqual(settings.getSettings(), before);
});

test("unknown keys are ignored, and __proto__ pollution goes nowhere", async () => {
  const res = await request(app)
    .put("/api/admin/settings")
    .set(auth(admin.token))
    .set("Content-Type", "application/json")
    .send('{"maxQuestionsPerRequest": 40, "isAdmin": true, "__proto__": {"polluted": true}}');
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body.defaults).sort(), ["allowedCategories", "maxQuestionsPerRequest", "maxSectionsPerRequest"]);
  assert.equal({}.polluted, undefined);
});

test("public endpoint shows current limits without logging in", async () => {
  await put({ maxQuestionsPerRequest: 25 });
  const res = await request(app).get("/api/assessments/settings");
  assert.equal(res.status, 200);
  assert.equal(res.body.settings.maxQuestionsPerRequest, 25);
});

// ---------- enforcement ----------
const gen = (sections, category = "technical", route = "generate") =>
  request(app).post(`/api/assessments/${route}`).send({ topic: "Topic", category, sections });

test("generation refuses more questions than the limit - on both generate routes", async () => {
  await put({ maxQuestionsPerRequest: 5 });
  for (const route of ["generate", "generate/stream"]) {
    const res = await gen([{ type: "mcq", count: 3, marksPerQuestion: 1 }, { type: "coding", count: 3, marksPerQuestion: 5 }], "technical", route);
    assert.equal(res.status, 400, route);
    assert.match(res.body.message, /at most 5 questions/);
  }
});

test("generation refuses too many sections", async () => {
  await put({ maxSectionsPerRequest: 1 });
  const res = await gen([{ type: "mcq", count: 1, marksPerQuestion: 1 }, { type: "coding", count: 1, marksPerQuestion: 5 }]);
  assert.equal(res.status, 400);
  assert.match(res.body.message, /at most 1 section per request/);
});

test("a request exactly at the limit is allowed through the checks", async () => {
  await put({ maxQuestionsPerRequest: 4, maxSectionsPerRequest: 2 });
  const res = await gen([{ type: "mcq", count: 2, marksPerQuestion: 1 }, { type: "coding", count: 2, marksPerQuestion: 5 }]);
  // passes the limits; it then fails only because no AI keys are configured in tests
  assert.notEqual(res.status, 400, JSON.stringify(res.body));
});

test("a turned-off category is refused for generate, regenerate and manual build", async () => {
  await put({ allowedCategories: ["technical"] });

  const g = await gen([{ type: "mcq", count: 1, marksPerQuestion: 1 }], "non-technical");
  assert.equal(g.status, 400);
  assert.match(g.body.message, /non-technical category is currently turned off/);

  const r = await request(app)
    .post("/api/assessments/regenerate-question")
    .send({ topic: "T", category: "non-technical", type: "mcq" });
  assert.equal(r.status, 400);

  const m = await request(app)
    .post("/api/assessments/build-manual")
    .send({ topic: "T", category: "non-technical", questions: samplePayload().questions });
  assert.equal(m.status, 400);

  const ok = await request(app)
    .post("/api/assessments/build-manual")
    .send({ topic: "T", category: "technical", questions: samplePayload().questions });
  assert.equal(ok.status, 200);
});

test("manual builds are capped too", async () => {
  await put({ maxQuestionsPerRequest: 1 });
  const res = await request(app).post("/api/assessments/build-manual").send({ topic: "T", questions: samplePayload().questions });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /at most 1 question per request/);
});

test("a refused request doesn't use up a guest's free generations", async () => {
  await put({ maxQuestionsPerRequest: 1 });
  for (let i = 0; i < 6; i++) {
    const res = await gen([{ type: "mcq", count: 5, marksPerQuestion: 1 }]);
    assert.equal(res.status, 400, `attempt ${i + 1} should still be a limit error, not the guest cap`);
  }
});

test("a hand-edited bad value falls back to the default instead of locking people out", async () => {
  const { Settings } = require("../models");
  const doc = Settings.findOne((s) => s.key === "platform");
  Settings.update(doc._id, { values: { maxQuestionsPerRequest: -5, maxSectionsPerRequest: 3, allowedCategories: [] } });
  const s = settings.getSettings();
  assert.equal(s.maxQuestionsPerRequest, 100);
  assert.equal(s.maxSectionsPerRequest, 3);
  assert.deepEqual(s.allowedCategories, ["technical", "non-technical"]);
});
