/**
 * draftStore.js
 * Server-side auto-save for a student's attempt in progress, so a dead phone
 * or a closed tab doesn't lose their answers.
 *
 * Drafts change every few seconds for every student, so they are NOT kept in
 * the main database file (that is rewritten in full on every change). They live
 * in memory and are flushed to a small separate file (drafts.json) at most once
 * every couple of seconds, atomically. The file is read back on start, so
 * drafts survive a server restart. Anything older than the TTL is dropped.
 *
 * A draft is: { sid, assessmentId, userId, startedAt, dur, answers, tabSwitches,
 * awaySeconds, savedAt }. It is deleted when the attempt is submitted.
 */
const fs = require("fs");
const path = require("path");

function createDraftStore({ dir, flushMs = 2000, ttlMs = 48 * 3600 * 1000, maxEntries = 20000, minGapMs = 1000 } = {}) {
  const file = path.join(dir, "drafts.json");
  const drafts = new Map();
  let dirty = false;
  let timer = null;

  function load() {
    try {
      const list = JSON.parse(fs.readFileSync(file, "utf-8"));
      const now = Date.now();
      for (const d of Array.isArray(list) ? list : []) {
        if (d && d.sid && now - d.savedAt < ttlMs) drafts.set(d.sid, d);
      }
    } catch {
      /* no file yet, or unreadable: start with no drafts */
    }
  }

  function flushNow() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    dirty = false;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify([...drafts.values()]));
      fs.renameSync(tmp, file);
    } catch {
      dirty = true; // try again on the next change
    }
  }

  function schedule() {
    dirty = true;
    if (!timer) {
      timer = setTimeout(flushNow, flushMs);
      if (timer.unref) timer.unref();
    }
  }

  function sweep(now = Date.now()) {
    for (const [sid, d] of drafts) {
      if (now - d.savedAt >= ttlMs) {
        drafts.delete(sid);
        dirty = true;
      }
    }
  }

  // Saves (replaces) the draft for an attempt. Returns { ok:true, savedAt } or
  // { ok:false, tooFast:true } when the same attempt saves more than once a second.
  function save(draft, now = Date.now()) {
    const prev = drafts.get(draft.sid);
    if (prev && now - prev.savedAt < minGapMs) return { ok: false, tooFast: true };
    sweep(now);
    drafts.delete(draft.sid); // re-insert so the oldest entries are first
    drafts.set(draft.sid, { ...draft, savedAt: now });
    while (drafts.size > maxEntries) drafts.delete(drafts.keys().next().value);
    schedule();
    return { ok: true, savedAt: now };
  }

  function get(sid, now = Date.now()) {
    const d = drafts.get(sid);
    if (!d) return null;
    if (now - d.savedAt >= ttlMs) {
      drafts.delete(sid);
      schedule();
      return null;
    }
    return d;
  }

  function remove(sid) {
    if (drafts.delete(sid)) schedule();
  }

  const size = () => drafts.size;

  load();
  return { save, get, remove, flushNow, size, file };
}

// The shared instance used by the app.
const store = createDraftStore({ dir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "..", "data-store") });
process.on("exit", () => store.flushNow());

module.exports = { createDraftStore, ...store };
