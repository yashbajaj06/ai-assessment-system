/**
 * data/index.js
 * Picks the database for the whole app:
 *   MONGODB_URI set   -> MongoDB (data/mongoStore.js)
 *   otherwise         -> the local JSON file (data/jsonStore.js), nothing to install
 *
 * Everything else imports { Collection, backend } from here, so the choice is
 * made in exactly one place. `await backend.init()` must run once before the
 * server starts taking requests (it loads MongoDB's data into memory; for the
 * JSON file it does nothing).
 */
const { DATA_DIR, DATA_FILE } = require("./paths");

const uri = (process.env.MONGODB_URI || "").trim();

let impl;
if (uri) {
  const { createMongoBackend, connectMongo } = require("./mongoStore");
  const core = createMongoBackend({});
  let closer = null;
  const backend = {
    ...core,
    describe: () => `MongoDB (${closer ? closer.databaseName : "connecting"})`,
    async init() {
      closer = await connectMongo(core, uri, { dbName: process.env.MONGODB_DB || undefined });
      await core.init();
    },
    async close() {
      if (closer) await closer.close();
      else await core.flush();
    },
  };
  impl = { Collection: core.Collection, backend };
} else {
  impl = require("./jsonStore");
}

module.exports = { Collection: impl.Collection, backend: impl.backend, DATA_DIR, DATA_FILE };
