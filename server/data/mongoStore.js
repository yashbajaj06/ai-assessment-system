/**
 * mongoStore.js
 * The MongoDB version of the data layer. It is used when MONGODB_URI is set
 * (see data/index.js); otherwise the app keeps using the JSON file.
 *
 * How it works - and why it is built this way:
 *  - Every collection is loaded from MongoDB once, at start-up, and kept in
 *    memory. Reads (find, findOne, findById, count) answer from memory, so the
 *    rest of the app keeps its simple synchronous calls and nothing else had
 *    to be rewritten.
 *  - Writes change memory immediately and are sent to MongoDB per DOCUMENT.
 *    Saving one student's submission rewrites that one assessment document,
 *    not the whole database like the JSON file did. Several quick changes to
 *    the same document are merged into one write (bulkWrite, a few times a
 *    second at most).
 *  - If MongoDB is briefly unreachable, the pending writes are kept and
 *    retried; they are not dropped. flush() waits until everything is saved
 *    and is called when the server shuts down.
 *
 * Limits to know about:
 *  - It assumes ONE server process owns the data (memory is the working copy).
 *    Running two instances against the same database would let them overwrite
 *    each other. A single Render/VPS instance is fine.
 *  - A crash in the instant between "answered the student" and "written to
 *    MongoDB" (tens of milliseconds) can lose that one change.
 *  - A MongoDB document is capped at 16 MB. Attempts are stored inside their
 *    assessment, so one assessment can hold roughly a thousand attempts or more
 *    before it nears that cap, depending on how much each student writes.
 */
const { nanoid } = require("nanoid");

const COLLECTIONS = ["users", "assessments", "questions", "moderationLogs", "settings", "batches", "meta"];
const FLUSH_DELAY_MS = 50;
const RETRY_DELAY_MS = 2000;

const copy = (doc) => ({ ...doc });

// `db` can be given now (tests pass a stand-in) or attached later, once the
// real connection exists - the collections are needed at require-time, the
// connection only at start-up.
function createMongoBackend({ db, flushMs = FLUSH_DELAY_MS, retryMs = RETRY_DELAY_MS, log = console } = {}) {
  let database = db || null;
  const need = () => {
    if (!database) throw new Error("MongoDB is not connected yet.");
    return database;
  };

  const collections = new Map(); // name -> MongoCollection
  const pending = new Map(); // name -> Map(id -> doc | null)  (null = delete)
  let timer = null;
  let inFlight = null;
  let lastError = null;

  function schedule(delay = flushMs) {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush().catch(() => {}); // failures are retried inside flush
    }, delay);
    if (timer.unref) timer.unref();
  }

  function mark(name, id, doc) {
    if (!pending.has(name)) pending.set(name, new Map());
    pending.get(name).set(id, doc ? copy(doc) : null);
    schedule();
  }

  function pendingCount() {
    let n = 0;
    for (const m of pending.values()) n += m.size;
    return n;
  }

  async function writeBatch(batch) {
    for (const [name, changes] of batch) {
      const ops = [];
      for (const [id, doc] of changes) {
        if (doc === null) ops.push({ deleteOne: { filter: { _id: id } } });
        else ops.push({ replaceOne: { filter: { _id: id }, replacement: doc, upsert: true } });
      }
      if (ops.length) await need().collection(name).bulkWrite(ops, { ordered: false });
    }
  }

  // Writes everything pending. Resolves when MongoDB has it all.
  async function flush() {
    if (inFlight) {
      await inFlight.catch(() => {});
    }
    while (pendingCount() > 0) {
      const batch = new Map(pending);
      pending.clear();
      inFlight = writeBatch(batch);
      try {
        await inFlight;
        lastError = null;
      } catch (err) {
        // Put the changes back unless something newer was queued meanwhile.
        for (const [name, changes] of batch) {
          if (!pending.has(name)) pending.set(name, new Map());
          const now = pending.get(name);
          for (const [id, doc] of changes) if (!now.has(id)) now.set(id, doc);
        }
        lastError = err;
        log.error && log.error(`MongoDB write failed (${err.message}); will retry in ${retryMs / 1000}s. ${pendingCount()} change(s) are held in memory.`);
        schedule(retryMs);
        throw err;
      } finally {
        inFlight = null;
      }
    }
  }

  class MongoCollection {
    constructor(name) {
      this.name = name;
      this._docs = [];
      this._index = new Map();
      collections.set(name, this);
    }

    _load(docs) {
      this._docs = docs.map(copy);
      this._rebuildIndex();
    }

    _rebuildIndex() {
      this._index.clear();
      this._docs.forEach((d, i) => this._index.set(d._id, i));
    }

    find(filterFn = () => true) {
      return this._docs.filter(filterFn).map(copy);
    }

    findOne(filterFn) {
      const doc = this._docs.find(filterFn);
      return doc ? copy(doc) : null;
    }

    findById(id) {
      const idx = this._index.get(id);
      return idx === undefined ? null : copy(this._docs[idx]);
    }

    insert(doc) {
      const now = new Date().toISOString();
      const record = { _id: nanoid(14), createdAt: now, updatedAt: now, ...doc };
      this._index.set(record._id, this._docs.length);
      this._docs.push(record);
      mark(this.name, record._id, record);
      return copy(record);
    }

    insertMany(docs) {
      return docs.map((d) => this.insert(d));
    }

    update(id, updates) {
      const idx = this._index.get(id);
      if (idx === undefined) return null;
      this._docs[idx] = { ...this._docs[idx], ...updates, updatedAt: new Date().toISOString() };
      mark(this.name, id, this._docs[idx]);
      return copy(this._docs[idx]);
    }

    updateMany(filterFn, updates) {
      let count = 0;
      this._docs.forEach((d, idx) => {
        if (filterFn(d)) {
          this._docs[idx] = { ...d, ...updates, updatedAt: new Date().toISOString() };
          mark(this.name, d._id, this._docs[idx]);
          count++;
        }
      });
      return count;
    }

    remove(id) {
      const idx = this._index.get(id);
      if (idx === undefined) return false;
      this._docs.splice(idx, 1);
      this._rebuildIndex();
      mark(this.name, id, null);
      return true;
    }

    removeMany(filterFn) {
      const gone = this._docs.filter(filterFn);
      if (gone.length === 0) return 0;
      this._docs = this._docs.filter((d) => !filterFn(d));
      this._rebuildIndex();
      gone.forEach((d) => mark(this.name, d._id, null));
      return gone.length;
    }

    count(filterFn = () => true) {
      return this._docs.filter(filterFn).length;
    }
  }

  async function init() {
    for (const name of COLLECTIONS) {
      if (!collections.has(name)) new MongoCollection(name);
    }
    for (const [name, col] of collections) {
      const docs = await need().collection(name).find({}).toArray();
      col._load(docs);
    }
  }

  return {
    name: "mongodb",
    Collection: MongoCollection,
    attach(d) {
      database = d;
    },
    init,
    flush,
    pendingCount,
    lastError: () => lastError,
    snapshot: () => Object.fromEntries([...collections].map(([name, col]) => [name, col.find()])),
    // Used by the migration script: wipes nothing, just stores what it is given.
    async importAll(data) {
      for (const name of COLLECTIONS) {
        const col = collections.get(name) || new MongoCollection(name);
        for (const doc of data[name] || []) {
          if (!doc._id) continue;
          if (col.findById(doc._id)) col.update(doc._id, doc);
          else {
            col._index.set(doc._id, col._docs.length);
            col._docs.push(copy(doc));
            mark(name, doc._id, doc);
          }
        }
      }
      await flush();
    },
  };
}

// Connects `backend` to a real MongoDB. Returns a function that closes it cleanly.
async function connectMongo(backend, uri, { dbName } = {}) {
  const { MongoClient } = require("mongodb"); // loaded only when MongoDB is used
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const db = client.db(dbName || undefined);
  backend.attach(db);
  // Indexes keep any future queries quick; not unique, so an old database
  // with a duplicate can never stop the server booting.
  await Promise.all([
    db.collection("users").createIndex({ email: 1 }),
    db.collection("assessments").createIndex({ shareSlug: 1 }),
    db.collection("assessments").createIndex({ user: 1 }),
  ]);
  return {
    databaseName: db.databaseName,
    close: async () => {
      await backend.flush();
      await client.close();
    },
  };
}

module.exports = { createMongoBackend, connectMongo, COLLECTIONS };
