/**
 * Copies everything from the local JSON database into MongoDB.
 *
 *   MONGODB_URI="mongodb+srv://..." node scripts/migrate-json-to-mongo.js
 *   (or put MONGODB_URI in server/.env and run: node scripts/migrate-json-to-mongo.js)
 *
 * Optional: --file path/to/db.json   (default: server/data-store/db.json)
 *
 * Safe to run more than once: documents are matched by _id and overwritten,
 * nothing is deleted. Your db.json is only read, never changed.
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const fs = require("fs");
const path = require("path");
const { createMongoBackend, connectMongo, COLLECTIONS } = require("../data/mongoStore");

async function main() {
  const uri = (process.env.MONGODB_URI || "").trim();
  if (!uri) {
    console.error("Set MONGODB_URI first (in server/.env or in the command).");
    process.exit(1);
  }
  const fileArg = process.argv.indexOf("--file");
  const file = fileArg > -1 ? path.resolve(process.argv[fileArg + 1]) : path.join(__dirname, "..", "data-store", "db.json");
  if (!fs.existsSync(file)) {
    console.error(`Cannot find ${file}`);
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(file, "utf-8"));

  const backend = createMongoBackend({});
  const conn = await connectMongo(backend, uri, { dbName: process.env.MONGODB_DB || undefined });
  await backend.init();
  console.log(`Connected to "${conn.databaseName}". Copying from ${file} ...`);

  await backend.importAll(data);

  for (const name of COLLECTIONS) {
    console.log(`  ${name.padEnd(15)} ${(data[name] || []).length} copied`);
  }
  await conn.close();
  console.log("Done. Start the server with MONGODB_URI set and it will use MongoDB.");
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
