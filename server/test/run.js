// Cross-platform test runner: finds every *.test.js in this folder and hands
// the explicit list to `node --test` (shell globs don't expand on Windows,
// and older Node versions don't understand glob patterns themselves).
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const files = fs
  .readdirSync(__dirname)
  .filter((f) => f.endsWith(".test.js"))
  .map((f) => path.join(__dirname, f));

const result = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(result.status === null ? 1 : result.status);
