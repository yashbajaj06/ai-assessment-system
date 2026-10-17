// Where local files live. Kept apart from the stores so asking for a folder
// never opens (or creates) a database file.
const path = require("path");

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "..", "data-store");
const DATA_FILE = path.join(DATA_DIR, "db.json");

module.exports = { DATA_DIR, DATA_FILE };
