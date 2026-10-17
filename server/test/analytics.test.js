const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app, request, makeUser, auth } = require("./helpers");
const { buildAnalytics, clampDays, normalizeTopic } = require("../services/analyticsService");
const { Assessments } = require("../models");

// Fixed "today" so every expectation below can be checked by hand.
const NOW = Date.parse("2026-10-09T12:00:00Z");
const a = (createdAt, topic, totalQuestions, extra = {}) => ({
  createdAt,
  topic,
  totalQuestions,
  mode: "generated",
  category: "technical",
  aiUsage: { estimatedCostUSD: 0 },
  ...extra,
});

const assessments = [
  a("2026-10-09T08:00:00Z", "Java", 10, { aiUsage: { estimatedCostUSD: 0.01 } }),
  a("2026-10-09T09:00:00Z", "java ", 5, { aiUsage: { estimatedCostUSD: 0.02 } }),
  a("2026-10-03T10:00:00Z", "Python", 4, { mode: "manual", aiUsage: { estimatedCostUSD: 0 } }),
  a("2026-09-26T00:00:00Z", "Java", 6), // first day of the 14-day range (inclusive)
  a("2026-09-25T23:59:59Z", "Java", 3), // last day of the previous period
  a("2026-09-11T10:00:00Z", "Old", 99), // before the previous period - ignored
  a("2026-10-10T10:00:00Z", "Future", 99), // after today - ignored
  a("not-a-date", "Broken", 99), // unreadable date - ignored
];
const users = [{ createdAt: "2026-10-08T10:00:00Z" }, { createdAt: "2026-09-20T10:00:00Z" }, { createdAt: "garbage" }];

test("clampDays keeps the range sane", () => {
  assert.equal(clampDays(undefined), 30);
  assert.equal(clampDays("abc"), 30);
  assert.equal(clampDays(3), 7);
  assert.equal(clampDays(9999), 365);
  assert.equal(clampDays("45"), 45);
  assert.equal(clampDays(10.9), 10);
});

test("topics that differ only by case/spacing are one topic", () => {
  assert.equal(normalizeTopic("  Operating   Systems "), normalizeTopic("operating systems"));
  assert.equal(normalizeTopic(""), "(untitled)");
});

test("daily trend covers every day in range, zeros included, and respects the edges", () => {
  const r = buildAnalytics({ assessments, users }, { days: 14, now: NOW });
  assert.deepEqual(r.range, { days: 14, from: "2026-09-26", to: "2026-10-09" });
  assert.equal(r.daily.length, 14);
  assert.equal(r.daily[0].date, "2026-09-26");
  assert.equal(r.daily[13].date, "2026-10-09");

  assert.equal(r.daily[13].assessments, 2);
  assert.equal(r.daily[13].questions, 15);
  assert.equal(r.daily[0].assessments, 1, "the first day of the range is included");
  assert.equal(r.daily[5].assessments, 0, "days with no activity are still listed");
  assert.equal(r.daily[12].newUsers, 1);

  assert.deepEqual(r.totals, { assessments: 4, questions: 25, newUsers: 1, aiCostUSD: 0.03 });
});

test("compares against the previous period of the same length", () => {
  const r = buildAnalytics({ assessments, users }, { days: 14, now: NOW });
  assert.deepEqual(r.previous, { assessments: 1, questions: 3, newUsers: 1, aiCostUSD: 0 });
  assert.equal(r.change.assessments, 300); // 1 -> 4
  assert.equal(r.change.questions, 733.3); // 3 -> 25
  assert.equal(r.change.newUsers, 0); // 1 -> 1
  assert.equal(r.change.aiCostUSD, null, "nothing before to compare to is null, not infinity");
});

test("manual builds add no AI cost; mode and category splits add up", () => {
  const r = buildAnalytics({ assessments, users }, { days: 14, now: NOW });
  assert.deepEqual(r.modes, { generated: 3, manual: 1 });
  assert.deepEqual(r.categories, [{ name: "technical", count: 4 }]);
  const cost = r.daily.reduce((s, d) => s + d.aiCostUSD, 0);
  assert.equal(Math.round(cost * 100) / 100, 0.03);
});

test("heatmap: topics merged, weekly buckets oldest to newest, busiest first", () => {
  const { heatmap } = buildAnalytics({ assessments, users }, { days: 14, now: NOW });
  assert.deepEqual(heatmap.weeks, ["2026-09-26", "2026-10-03"]);
  assert.equal(heatmap.topics.length, 2);

  const [java, python] = heatmap.topics;
  assert.equal(java.topic, "Java"); // most common spelling wins
  assert.equal(java.total, 3);
  assert.deepEqual(java.counts, [1, 2]); // Sep 26 -> older week; both Oct 9 entries -> newest
  assert.deepEqual([python.topic, python.total, python.counts], ["Python", 1, [0, 1]]);
  assert.equal(heatmap.max, 2);
});

test("heatmap keeps only the busiest topics", () => {
  const many = Array.from({ length: 12 }, (_, i) => a("2026-10-09T08:00:00Z", `Topic ${i}`, 1));
  many.push(a("2026-10-08T08:00:00Z", "Topic 3", 1)); // Topic 3 is the busiest
  const { heatmap } = buildAnalytics({ assessments: many }, { days: 14, now: NOW });
  assert.equal(heatmap.topics.length, 8);
  assert.equal(heatmap.topics[0].topic, "Topic 3");
});

test("no data gives a full set of zero days and an empty heatmap", () => {
  const r = buildAnalytics({}, { days: 7, now: NOW });
  assert.equal(r.daily.length, 7);
  assert.ok(r.daily.every((d) => d.assessments === 0 && d.questions === 0 && d.newUsers === 0));
  assert.deepEqual(r.heatmap.topics, []);
  assert.equal(r.heatmap.max, 0);
  assert.equal(r.change.assessments, 0);
});

test("heatmap uses whole 7-day windows only; the leftover days still count in totals", () => {
  // 10-day range = one whole week (Oct 3-9) + 3 leftover days (Sep 30 - Oct 2)
  const r = buildAnalytics(
    { assessments: [a("2026-10-09T08:00:00Z", "X", 1), a("2026-10-05T08:00:00Z", "X", 1), a("2026-09-30T08:00:00Z", "X", 1)] },
    { days: 10, now: NOW }
  );
  assert.deepEqual(r.heatmap.weeks, ["2026-10-03"]);
  assert.deepEqual(r.heatmap.topics[0].counts, [2]);
  assert.equal(r.heatmap.topics[0].total, 2, "Total always equals the sum of the cells");
  assert.equal(r.totals.assessments, 3, "...while the range totals include every day");
});

test("a 30-day range gives four full weeks, newest last", () => {
  const { heatmap } = buildAnalytics({ assessments: [a("2026-10-09T08:00:00Z", "X", 1)] }, { days: 30, now: NOW });
  assert.deepEqual(heatmap.weeks, ["2026-09-12", "2026-09-19", "2026-09-26", "2026-10-03"]);
  assert.deepEqual(heatmap.topics[0].counts, [0, 0, 0, 1]);
});

// ---------- endpoint ----------
test("analytics endpoint is admin-only and returns the full shape", async () => {
  const admin = makeUser("admin");
  const normal = makeUser("user");

  assert.equal((await request(app).get("/api/admin/analytics")).status, 401);
  assert.equal((await request(app).get("/api/admin/analytics").set(auth(normal.token))).status, 403);

  Assessments.insert({ user: admin.user._id, topic: "Networks", category: "technical", mode: "generated", totalQuestions: 7, aiUsage: { estimatedCostUSD: 0.01 }, questions: [] });

  const res = await request(app).get("/api/admin/analytics?days=14").set(auth(admin.token));
  assert.equal(res.status, 200);
  assert.equal(res.body.range.days, 14);
  assert.equal(res.body.daily.length, 14);
  assert.ok(res.body.totals.assessments >= 1);
  assert.equal(res.body.heatmap.topics[0].topic, "Networks");

  const wild = await request(app).get("/api/admin/analytics?days=99999").set(auth(admin.token));
  assert.equal(wild.body.range.days, 365);
  const junk = await request(app).get("/api/admin/analytics?days=abc").set(auth(admin.token));
  assert.equal(junk.body.range.days, 30);
});

test("the overview's topic chart merges topics that differ only by case", async () => {
  const admin = makeUser("admin");
  for (const t of ["Rust", "rust ", "RUST", "Go"]) {
    Assessments.insert({ user: admin.user._id, topic: t, category: "technical", mode: "manual", totalQuestions: 1, questions: [] });
  }
  const res = await request(app).get("/api/admin/stats").set(auth(admin.token));
  const rust = res.body.topicBreakdown.filter((t) => t._id.toLowerCase().trim() === "rust");
  assert.equal(rust.length, 1, "one bar, not three");
  assert.equal(rust[0].count, 3);
});
