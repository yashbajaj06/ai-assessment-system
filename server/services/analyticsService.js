/**
 * analyticsService.js
 * Builds the admin analytics: trends over time and a topic heatmap.
 *
 * Pure functions over plain arrays (no database calls), so they are easy to
 * test. All dates are bucketed by UTC day. The heatmap uses rolling 7-day
 * buckets that end on the last day of the range, so the newest column is
 * always "the most recent 7 days".
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_DAYS = 7;
const MAX_DAYS = 365;
const DEFAULT_DAYS = 30;
const HEATMAP_TOPICS = 8;

function clampDays(raw) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(MIN_DAYS, n));
}

const dayStartMs = (ms) => Math.floor(ms / DAY_MS) * DAY_MS;
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const timeOf = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

// "Java", "java " and "JAVA" are one topic.
const normalizeTopic = (t) => String(t || "").trim().replace(/\s+/g, " ").toLowerCase() || "(untitled)";

function pctChange(current, previous) {
  if (!previous) return current ? null : 0; // null = "new" (nothing before to compare to)
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/**
 * @param {{assessments: object[], users: object[]}} data
 * @param {{days?: number, now?: number}} options
 */
function buildAnalytics({ assessments = [], users = [] }, { days, now = Date.now() } = {}) {
  const range = clampDays(days);
  const endDay = dayStartMs(now); // today (UTC), inclusive
  const startDay = endDay - (range - 1) * DAY_MS;
  const prevStartDay = startDay - range * DAY_MS;

  // ----- daily trend, every day present (zeros included) -----
  const daily = [];
  const dayIndex = new Map();
  for (let i = 0; i < range; i++) {
    const ms = startDay + i * DAY_MS;
    dayIndex.set(dayKey(ms), i);
    daily.push({ date: dayKey(ms), assessments: 0, questions: 0, newUsers: 0, aiCostUSD: 0 });
  }

  const totals = { assessments: 0, questions: 0, newUsers: 0, aiCostUSD: 0 };
  const previous = { assessments: 0, questions: 0, newUsers: 0, aiCostUSD: 0 };
  const topicStats = new Map(); // normalized -> { names: Map(display->count), total, weekCounts }
  // Whole 7-day windows only: a partial leading window would look quieter
  // than it really was next to its full neighbours. Days beyond the last
  // whole window still count in the daily trend and the totals.
  const weekCount = Math.max(1, Math.floor(range / 7));

  const modeCounts = { generated: 0, manual: 0 };
  const categoryCounts = {};

  for (const a of assessments) {
    const t = timeOf(a.createdAt);
    if (t === null) continue;
    const day = dayStartMs(t);
    const questions = Number(a.totalQuestions) || 0;
    const cost = a.mode === "generated" ? Number(a.aiUsage && a.aiUsage.estimatedCostUSD) || 0 : 0;

    if (day >= prevStartDay && day < startDay) {
      previous.assessments += 1;
      previous.questions += questions;
      previous.aiCostUSD += cost;
      continue;
    }
    if (day < startDay || day > endDay) continue;

    const row = daily[dayIndex.get(dayKey(day))];
    row.assessments += 1;
    row.questions += questions;
    row.aiCostUSD += cost;
    totals.assessments += 1;
    totals.questions += questions;
    totals.aiCostUSD += cost;

    modeCounts[a.mode === "manual" ? "manual" : "generated"] += 1;
    categoryCounts[a.category || "unknown"] = (categoryCounts[a.category || "unknown"] || 0) + 1;

    // heatmap bucket: 0 = oldest week ... weekCount-1 = most recent 7 days
    const weeksAgo = Math.floor((endDay - day) / (7 * DAY_MS));
    const bucket = weekCount - 1 - weeksAgo;
    if (bucket < 0 || bucket >= weekCount) continue; // older than the last whole window
    const key = normalizeTopic(a.topic);
    if (!topicStats.has(key)) topicStats.set(key, { names: new Map(), total: 0, counts: new Array(weekCount).fill(0) });
    const stat = topicStats.get(key);
    const display = String(a.topic || "").trim() || "(untitled)";
    stat.names.set(display, (stat.names.get(display) || 0) + 1);
    stat.total += 1;
    stat.counts[bucket] += 1;
  }

  for (const u of users) {
    const t = timeOf(u.createdAt);
    if (t === null) continue;
    const day = dayStartMs(t);
    if (day >= prevStartDay && day < startDay) previous.newUsers += 1;
    else if (day >= startDay && day <= endDay) {
      daily[dayIndex.get(dayKey(day))].newUsers += 1;
      totals.newUsers += 1;
    }
  }

  const round4 = (n) => Math.round(n * 10000) / 10000;
  daily.forEach((d) => (d.aiCostUSD = round4(d.aiCostUSD)));
  totals.aiCostUSD = round4(totals.aiCostUSD);
  previous.aiCostUSD = round4(previous.aiCostUSD);

  // ----- heatmap: top topics x weekly buckets -----
  const weeks = [];
  for (let w = 0; w < weekCount; w++) {
    const bucketEnd = endDay - (weekCount - 1 - w) * 7 * DAY_MS;
    weeks.push(dayKey(bucketEnd - 6 * DAY_MS));
  }
  const topics = [...topicStats.values()]
    .map((s) => ({
      topic: [...s.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
      total: s.total,
      counts: s.counts,
    }))
    .sort((a, b) => b.total - a.total || a.topic.localeCompare(b.topic))
    .slice(0, HEATMAP_TOPICS);
  const max = topics.reduce((m, t) => Math.max(m, ...t.counts), 0);

  return {
    range: { days: range, from: dayKey(startDay), to: dayKey(endDay) },
    totals,
    previous,
    change: {
      assessments: pctChange(totals.assessments, previous.assessments),
      questions: pctChange(totals.questions, previous.questions),
      newUsers: pctChange(totals.newUsers, previous.newUsers),
      aiCostUSD: pctChange(totals.aiCostUSD, previous.aiCostUSD),
    },
    daily,
    heatmap: { weeks, topics, max },
    modes: modeCounts,
    categories: Object.entries(categoryCounts).map(([name, count]) => ({ name, count })),
  };
}

module.exports = { buildAnalytics, clampDays, normalizeTopic, DEFAULT_DAYS, MIN_DAYS, MAX_DAYS, HEATMAP_TOPICS };
