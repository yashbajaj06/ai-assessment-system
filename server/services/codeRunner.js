/**
 * codeRunner.js
 * Runs a student's JavaScript against the teacher's test cases.
 *
 * Student code is untrusted, so it never runs inside the server process. Each
 * run is a separate Node process started with the permission model
 * (`--permission`): no file reads or writes, no child processes, no workers,
 * no native addons. It also gets an empty environment (no keys or secrets), a
 * small memory limit, a hard time limit and a capped output size.
 *
 * Needs a Node version with --permission (22.13+ or 23.5+). Where that isn't
 * available the runner reports itself unavailable and coding answers fall
 * back to manual grading - it never runs student code unsandboxed.
 *
 * The program reads its input from the `input` variable (the whole input as
 * a string) or from standard input, and prints its answer with console.log.
 */
const { spawn } = require("child_process");

const MAX_TESTS = 20;
const MAX_FIELD = 2000;
const MAX_OUTPUT = 100 * 1024;
const TIME_LIMIT_MS = 2000;
const MAX_PARALLEL = 2;

// ---------- test cases ----------
// Keeps well-formed test cases only: text input (may be empty), a non-empty
// expected output, and a hidden flag.
function cleanTestCases(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const t of raw) {
    if (!t || typeof t !== "object") continue;
    const input = typeof t.input === "string" ? t.input : t.input === undefined || t.input === null ? "" : String(t.input);
    const expectedOutput = typeof t.expectedOutput === "string" ? t.expectedOutput : t.expectedOutput === undefined || t.expectedOutput === null ? "" : String(t.expectedOutput);
    if (expectedOutput.trim() === "") continue;
    out.push({
      input: input.slice(0, MAX_FIELD),
      expectedOutput: expectedOutput.slice(0, MAX_FIELD),
      hidden: t.hidden === true || t.hidden === "true",
    });
    if (out.length >= MAX_TESTS) break;
  }
  return out;
}

// Same output if it matches line by line, ignoring trailing spaces, Windows
// line endings and blank lines at the very start or end.
function normalizeOutput(text) {
  return String(text)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .trim();
}
const sameOutput = (actual, expected) => normalizeOutput(actual) === normalizeOutput(expected);

// ---------- running ----------
let waiting = [];
let running = 0;
function slot() {
  return new Promise((resolve) => {
    const go = () => {
      running += 1;
      resolve(() => {
        running -= 1;
        const next = waiting.shift();
        if (next) next();
      });
    };
    if (running < MAX_PARALLEL) go();
    else waiting.push(go);
  });
}

const PRELUDE =
  'let __in;Object.defineProperty(globalThis,"input",{get(){if(__in===undefined)__in=require("fs").readFileSync(0,"utf8");return __in;},configurable:true});';

function childEnv() {
  const env = {};
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot; // Windows needs it to start at all
  return env;
}

// "SyntaxError: Unexpected identifier 'is'" out of node's stderr, or "".
function errorLine(stderr) {
  const line = String(stderr)
    .split(/\r?\n/)
    .find((l) => /^[A-Za-z]*Error\b/.test(l.trim()));
  return line ? line.trim().replace(/\/[^\s:)]+/g, "").slice(0, 200) : "";
}

// Resolves { ok, stdout } or { ok:false, reason: "timeout" | "error" | "output" }.
function runOnce(code, input, timeLimitMs = TIME_LIMIT_MS) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(process.execPath, ["--permission", "--max-old-space-size=64", "-e", PRELUDE + "\n" + code], {
        env: childEnv(),
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch {
      return resolve({ ok: false, reason: "error" });
    }

    let stdout = "";
    let stderr = "";
    let tooMuch = false;
    let timedOut = false;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeLimitMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (stdout.length > MAX_OUTPUT) {
        tooMuch = true;
        child.kill("SIGKILL");
      }
    });
    // Kept (briefly) so a student running their code sees why it failed. Only
    // the one-line error message is ever passed on, never a stack trace.
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4096) stderr += chunk.toString("utf8");
    });
    child.on("error", () => finish({ ok: false, reason: "error" }));
    child.on("close", (exitCode) => {
      if (timedOut) return finish({ ok: false, reason: "timeout" });
      if (tooMuch) return finish({ ok: false, reason: "output" });
      if (exitCode === 0) return finish({ ok: true, stdout });
      const message = errorLine(stderr);
      finish(message ? { ok: false, reason: "error", message } : { ok: false, reason: "error" });
    });
    child.stdin.on("error", () => {}); // the program may exit without reading its input
    child.stdin.end(input);
  });
}

let availability = null;
// True when this Node can run the sandbox.
function isAvailable() {
  if (!availability) {
    availability = new Promise((resolve) => {
      const child = spawn(process.execPath, ["--permission", "-e", "process.exit(0)"], { env: childEnv(), stdio: "ignore", windowsHide: true });
      child.on("error", () => resolve(false));
      child.on("close", (c) => resolve(c === 0));
    });
  }
  return availability;
}

/**
 * Runs `code` on every test case.
 * @returns {{passed:number,total:number}|{error:string}}  error means "couldn't
 * run it" (not a wrong answer), so the caller should leave it for a teacher.
 */
async function runTests(code, testCases, { timeLimitMs = TIME_LIMIT_MS, deadline = Infinity } = {}) {
  const tests = cleanTestCases(testCases);
  if (tests.length === 0) return { error: "no test cases" };
  if (!(await isAvailable())) return { error: "sandbox unavailable" };

  let passed = 0;
  for (const t of tests) {
    // A shared time budget (several coding questions in one submission) so a
    // submit can't hold the request open for minutes.
    if (Date.now() >= deadline) return { error: "out of time" };
    const release = await slot();
    let result;
    try {
      result = await runOnce(code, t.input, Math.min(timeLimitMs, Math.max(100, deadline - Date.now())));
    } finally {
      release();
    }
    if (result.ok && sameOutput(result.stdout, t.expectedOutput)) passed += 1;
  }
  return { passed, total: tests.length };
}

/**
 * "Run my code": runs the code on the given (visible) tests and says what
 * happened on each. Never marks anything.
 * @returns {{ results: {input,expectedOutput,passed,actual,reason?,message?}[] } | { error: string }}
 */
async function runExamples(code, testCases, { timeLimitMs = TIME_LIMIT_MS, deadline = Infinity } = {}) {
  const tests = cleanTestCases(testCases);
  if (tests.length === 0) return { error: "no test cases" };
  if (!(await isAvailable())) return { error: "sandbox unavailable" };

  const results = [];
  for (const t of tests) {
    if (Date.now() >= deadline) {
      results.push({ input: t.input, expectedOutput: t.expectedOutput, passed: false, actual: "", reason: "timeout" });
      continue;
    }
    const release = await slot();
    let r;
    try {
      r = await runOnce(code, t.input, Math.min(timeLimitMs, Math.max(100, deadline - Date.now())));
    } finally {
      release();
    }
    const row = { input: t.input, expectedOutput: t.expectedOutput, passed: r.ok && sameOutput(r.stdout, t.expectedOutput), actual: r.ok ? r.stdout.slice(0, 1000) : "" };
    if (!r.ok) {
      row.reason = r.reason;
      if (r.message) row.message = r.message;
    }
    results.push(row);
  }
  return { results };
}

module.exports = {
  runExamples, cleanTestCases, normalizeOutput, sameOutput, runOnce, runTests, isAvailable, MAX_TESTS };
