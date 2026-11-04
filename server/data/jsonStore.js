/**
 * jsonStore.js
 * A tiny embedded database: everything lives in one JSON file on disk
 * (server/data-store/db.json). No MongoDB, no separate service to install
 * or run - the file is created automatically on first start.
 *
 * Hardening notes:
 * - Writes are atomic: each save writes to a temp file first, then renames
 *   it over the real file. A crash mid-write leaves the previous good file
 *   intact instead of a half-written, corrupt one.
 * - Each collection keeps an in-memory id -> array-index map, so findById
 *   (used on essentially every authenticated request, via the JWT's user
 *   id) is O(1) instead of scanning the whole collection.
 *
 * Good enough for a college project / single-instance deployment. It is
 * NOT meant for high concurrency or multiple server instances, since writes
 * are whole-file rewrites. Swap this module out for a real database later
 * if that ever matters - every caller only talks to the methods below.
 */

const fs = require("fs");
const path = require("path");
const { nanoid } = require("nanoid");

// DATA_DIR can be pointed somewhere else (a mounted disk on a host, or a temp
// folder in tests) without touching code. Default is server/data-store.
const { DATA_DIR, DATA_FILE } = require("./paths");

const EMPTY_DB = { users: [], assessments: [], questions: [], moderationLogs: [], settings: [], batches: [], meta: [] };

function loadRaw() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(EMPTY_DB, null, 2));
    return { ...EMPTY_DB };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    return { ...EMPTY_DB, ...parsed };
  } catch (err) {
    console.error(
      `Could not parse ${DATA_FILE} (${err.message}). Starting from an empty database - your old data file is still on disk if you want to inspect it.`
    );
    return { ...EMPTY_DB };
  }
}

const raw = loadRaw();

// Write-to-temp-then-rename: rename is atomic on the same filesystem, so a
// process crash or power loss mid-write can never leave db.json half
// written. Worst case, the temp file is left behind and the last good
// db.json survives untouched.
function persist() {
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(raw, null, 2));
  fs.renameSync(tmpFile, DATA_FILE);
}

class Collection {
  constructor(name) {
    this.name = name;
    if (!raw[name]) raw[name] = [];
    this._index = new Map();
    this._rebuildIndex();
  }

  _rebuildIndex() {
    this._index.clear();
    this._arr.forEach((doc, i) => this._index.set(doc._id, i));
  }

  get _arr() {
    return raw[this.name];
  }

  find(filterFn = () => true) {
    return this._arr.filter(filterFn).map((d) => ({ ...d }));
  }

  findOne(filterFn) {
    const doc = this._arr.find(filterFn);
    return doc ? { ...doc } : null;
  }

  // O(1) via the id index, instead of scanning the collection - this is the
  // lookup every authenticated request makes (resolving the JWT's user id),
  // so it's the one that matters most as data grows.
  findById(id) {
    const idx = this._index.get(id);
    if (idx === undefined) return null;
    const doc = this._arr[idx];
    return doc ? { ...doc } : null;
  }

  insert(doc) {
    const now = new Date().toISOString();
    const record = { _id: nanoid(14), createdAt: now, updatedAt: now, ...doc };
    this._index.set(record._id, this._arr.length);
    this._arr.push(record);
    persist();
    return { ...record };
  }

  insertMany(docs) {
    return docs.map((d) => this.insert(d));
  }

  update(id, updates) {
    const idx = this._index.get(id);
    if (idx === undefined) return null;
    this._arr[idx] = { ...this._arr[idx], ...updates, updatedAt: new Date().toISOString() };
    persist();
    return { ...this._arr[idx] };
  }

  updateMany(filterFn, updates) {
    let count = 0;
    this._arr.forEach((d, idx) => {
      if (filterFn(d)) {
        this._arr[idx] = { ...d, ...updates, updatedAt: new Date().toISOString() };
        count++;
      }
    });
    if (count) persist();
    return count;
  }

  remove(id) {
    const idx = this._index.get(id);
    if (idx === undefined) return false;
    raw[this.name].splice(idx, 1);
    this._rebuildIndex();
    persist();
    return true;
  }

  removeMany(filterFn) {
    const before = this._arr.length;
    raw[this.name] = this._arr.filter((d) => !filterFn(d));
    const removedCount = before - raw[this.name].length;
    if (removedCount) {
      this._rebuildIndex();
      persist();
    }
    return removedCount;
  }

  count(filterFn = () => true) {
    return this._arr.filter(filterFn).length;
  }
}

// The same surface as the MongoDB store, so the rest of the app doesn't care which is in use.
const backend = {
  name: "json-file",
  describe: () => `local file database at ${DATA_FILE}`,
  init: async () => {},
  flush: async () => {},
  close: async () => {},
  snapshot: () => JSON.parse(JSON.stringify(raw)),
};

module.exports = { Collection, DATA_FILE, DATA_DIR, backend };
