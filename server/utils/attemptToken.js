/**
 * attemptToken.js
 * A signed "you started this attempt at T" receipt, handed to the student
 * when they begin and sent back when they submit. It is what lets the SERVER
 * enforce the time limit: the start time lives inside the signed token, so a
 * student can't edit it, and the browser's clock is never trusted.
 *
 * It uses its own JWT audience, so it can never be used as a login token
 * (and a login token is never accepted here).
 */
const jwt = require("jsonwebtoken");

const AUDIENCE = "assessment-attempt";
// Covers network delay and the auto-submit that fires exactly at 0:00.
const GRACE_SECONDS = 60;
// How long a student has to finish a paper that has no time limit.
const UNTIMED_HOURS = 24;

function issue({ sid, assessmentId, startedAt, durationMinutes }) {
  return jwt.sign(
    { sid, aid: assessmentId, startedAt, dur: Number(durationMinutes) > 0 ? Number(durationMinutes) : 0 },
    process.env.JWT_SECRET,
    { audience: AUDIENCE, expiresIn: "7d" }
  );
}

// Returns { sid, aid, startedAt, dur } or null for anything not valid.
function verify(token) {
  if (!token || typeof token !== "string") return null;
  try {
    const p = jwt.verify(token, process.env.JWT_SECRET, { audience: AUDIENCE });
    if (!p.sid || !p.aid || !Number.isFinite(p.startedAt)) return null;
    return { sid: p.sid, aid: p.aid, startedAt: p.startedAt, dur: Number(p.dur) || 0 };
  } catch {
    return null;
  }
}

// Milliseconds a student may still take, and the hard cut-off for submitting.
function timing(payload, now = Date.now()) {
  const limitMs = payload.dur > 0 ? payload.dur * 60 * 1000 : UNTIMED_HOURS * 3600 * 1000;
  const endsAt = payload.startedAt + limitMs;
  return {
    endsAt,
    secondsLeft: Math.max(0, Math.ceil((endsAt - now) / 1000)),
    expired: now > endsAt,
    // Past this, a submission is refused.
    tooLate: now > endsAt + GRACE_SECONDS * 1000,
    timed: payload.dur > 0,
  };
}

// A short-lived pass to fetch ONE finished attempt's marksheet. Guests have no
// account, so this is how they get their own PDF back after submitting.
const MARKSHEET_AUDIENCE = "attempt-marksheet";

function issueMarksheet({ sid, assessmentId }) {
  return jwt.sign({ sid, aid: assessmentId }, process.env.JWT_SECRET, { audience: MARKSHEET_AUDIENCE, expiresIn: "6h" });
}

function verifyMarksheet(token) {
  if (!token || typeof token !== "string") return null;
  try {
    const p = jwt.verify(token, process.env.JWT_SECRET, { audience: MARKSHEET_AUDIENCE });
    return p.sid && p.aid ? { sid: p.sid, aid: p.aid } : null;
  } catch {
    return null;
  }
}

module.exports = { issue, verify, timing, GRACE_SECONDS, issueMarksheet, verifyMarksheet };
