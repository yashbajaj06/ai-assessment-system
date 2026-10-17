/**
 * The MongoDB data layer, tested against a small in-memory stand-in for the
 * driver (there is no MongoDB server in the test environment). The stand-in
 * implements the three calls the store uses: find().toArray(), bulkWrite(),
 * and records every bulkWrite so the tests can check HOW data is written.
 */
require("./helpers");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createMongoBackend } = require("../data/mongoStore");
const jsonStore = require("../data/jsonStore");

function fakeDb({ failTimes = 0 } = {}) {
  const data = new Map(); // collection -> Map(_id -> doc)
  const writes = []; // { collection, ops }
  let failures = failTimes;
  const col = (name) => {
    if (!data.has(name)) data.set(name, new Map());
    return {
      find: () => ({ toArray: async () => [...data.get(name).values()].map((d) => ({ ...d })) }),
      bulkWrite: async (ops) => {
        if (failures > 0) {
          failures -= 1;
          throw new Error("network down");
        }
        writes.push({ collection: name, ops });
        for (const op of ops) {
          if (op.replaceOne) data.get(name).set(op.replaceOne.filter._id, { ...op.replaceOne.replacement });
          if (op.deleteOne) data.get(name).delete(op.deleteOne.filter._id);
        }
      },
    };
  };
  return { collection: col, data, writes };
}

const quiet = { error() {}, warn() {}, info() {} };

async function fresh(opts) {
  const db = fakeDb(opts);
  const backend = createMongoBackend({ db, flushMs: 5, retryMs: 20, log: quiet });
  const Users = new backend.Collection("users");
  await backend.init();
  return { db, backend, Users };
}

// The same behaviours must hold for both backends.
for (const kind of ["json-file", "mongodb"]) {
  test(`[${kind}] insert, find, update, remove behave the same`, async () => {
    let Col;
    let backend = null;
    if (kind === "json-file") Col = new jsonStore.Collection("contract_" + Date.now());
    else {
      const f = await fresh();
      backend = f.backend;
      Col = new backend.Collection("assessments");
    }

    const a = Col.insert({ name: "A", n: 1 });
    const b = Col.insert({ name: "B", n: 2 });
    assert.ok(a._id && a.createdAt && a.updatedAt);
    assert.equal(Col.count(), 2);
    assert.equal(Col.findById(a._id).name, "A");
    assert.equal(Col.findOne((d) => d.n === 2)._id, b._id);
    assert.equal(Col.find((d) => d.n >= 1).length, 2);
    assert.equal(Col.findById("missing"), null);

    // Returned objects are copies - changing one must not change the store.
    const got = Col.findById(a._id);
    got.name = "CHANGED";
    assert.equal(Col.findById(a._id).name, "A");

    const up = Col.update(a._id, { n: 10 });
    assert.equal(up.n, 10);
    assert.equal(up.name, "A");
    assert.equal(Col.update("missing", { n: 1 }), null);

    assert.equal(Col.updateMany((d) => d.n === 2, { tag: "x" }), 1);
    assert.equal(Col.findById(b._id).tag, "x");

    assert.equal(Col.remove(a._id), true);
    assert.equal(Col.remove(a._id), false);
    assert.equal(Col.count(), 1);
    assert.equal(Col.removeMany(() => true), 1);
    assert.equal(Col.count(), 0);
    if (backend) await backend.flush();
  });
}

test("data written to MongoDB is loaded back on the next start", async () => {
  const { db, backend, Users } = await fresh();
  const u = Users.insert({ name: "Ann", email: "ann@example.com" });
  Users.update(u._id, { name: "Ann B" });
  await backend.flush();

  const again = createMongoBackend({ db, log: quiet });
  const U2 = new again.Collection("users");
  await again.init();
  assert.equal(U2.count(), 1);
  assert.equal(U2.findById(u._id).name, "Ann B");
});

test("a change writes only that document, and quick repeats are merged into one write", async () => {
  const { db, backend, Users } = await fresh();
  const many = Array.from({ length: 200 }, (_, i) => Users.insert({ name: "U" + i }));
  await backend.flush();
  db.writes.length = 0;

  // 50 quick updates to one document
  for (let i = 0; i < 50; i++) Users.update(many[7]._id, { n: i });
  await backend.flush();

  const ops = db.writes.flatMap((w) => w.ops);
  assert.equal(ops.length, 1, "one write for the one changed document");
  assert.equal(ops[0].replaceOne.filter._id, many[7]._id);
  assert.equal(ops[0].replaceOne.replacement.n, 49, "the last value wins");
  assert.equal(db.data.get("users").size, 200);
});

test("removals reach MongoDB", async () => {
  const { db, backend, Users } = await fresh();
  const a = Users.insert({ name: "A" });
  Users.insert({ name: "B" });
  await backend.flush();
  Users.remove(a._id);
  await backend.flush();
  assert.equal(db.data.get("users").size, 1);
  assert.equal(db.data.get("users").has(a._id), false);
});

test("an insert followed by a remove before the write leaves nothing behind", async () => {
  const { db, backend, Users } = await fresh();
  const a = Users.insert({ name: "A" });
  Users.remove(a._id);
  await backend.flush();
  assert.equal((db.data.get("users") || new Map()).size, 0);
});

test("if MongoDB is unreachable, changes are kept and written once it is back", async () => {
  const { db, backend, Users } = await fresh({ failTimes: 2 });
  const u = Users.insert({ name: "Held" });
  await assert.rejects(backend.flush(), /network down/);
  assert.equal(backend.pendingCount(), 1, "the change is still waiting");
  assert.equal(Users.findById(u._id).name, "Held", "the app keeps working from memory");

  await assert.rejects(backend.flush(), /network down/);
  await backend.flush(); // third try succeeds
  assert.equal(backend.pendingCount(), 0);
  assert.equal(db.data.get("users").get(u._id).name, "Held");
});

test("a newer change made while a write was failing is not overwritten by the retry", async () => {
  const { db, backend, Users } = await fresh({ failTimes: 1 });
  const u = Users.insert({ name: "v1" });
  const p = backend.flush().catch(() => {});
  Users.update(u._id, { name: "v2" });
  await p;
  await backend.flush();
  assert.equal(db.data.get("users").get(u._id).name, "v2");
});

test("it retries by itself in the background", async () => {
  const { db, backend, Users } = await fresh({ failTimes: 1 });
  const u = Users.insert({ name: "Auto" });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(backend.pendingCount(), 0);
  assert.equal(db.data.get("users").get(u._id).name, "Auto");
});

test("importAll copies a JSON database in, keeps existing ids, and can be repeated", async () => {
  const { db, backend } = await fresh();
  const dump = {
    users: [{ _id: "u1", name: "One", email: "one@example.com" }],
    assessments: [{ _id: "a1", topic: "T", attempts: [{ _id: "x", score: 3 }] }],
    questions: [],
  };
  await backend.importAll(dump);
  await backend.importAll(dump);
  assert.equal(db.data.get("users").size, 1);
  assert.equal(db.data.get("assessments").get("a1").attempts[0].score, 3);
  const snap = backend.snapshot();
  assert.equal(snap.users.length, 1);
  assert.ok(Array.isArray(snap.settings));
});

test("using the store before connecting gives a clear error", async () => {
  const backend = createMongoBackend({ log: quiet });
  const C = new backend.Collection("users");
  C.insert({ name: "x" });
  await assert.rejects(backend.flush(), /not connected/);
});
