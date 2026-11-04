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
 *
 * Other languages (Python, Java, C++, ...) are run by a Judge0 server when one
 * is configured (see judge0.js). `execute` picks the right place; everything
 * below it - tests, examples, a free "Run" - works for every language.
 */
const { spawn } = require("child_process");
const judge0 = require("./judge0");
const { languageOrDefault, labelOf, LANGUAGES } = require("../utils/codeLanguages");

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

// The error a student's program printed, tidied for display: no file paths, no
// lines from inside Node itself, no version banner, and capped in length.
function cleanStderr(stderr) {
  const lines = String(stderr)
    .split(/\r?\n/)
    .filter((l) => !/node:internal|\[eval\]-wrapper|^Node\.js v\d/.test(l.trim()))
    // The program starts one line after the first line of the student's code
    // (a line of setup comes first), so line numbers are shifted back by one.
    .map((l) => l.replace(/\[eval\]:(\d+)(?::(\d+))?/g, (_, n, c) => `line ${Math.max(1, Number(n) - 1)}${c ? `, column ${c}` : ""}`))
    .map((l) => l.replace(/\/[^\s:)]+/g, ""))
    .map((l) => l.replace(/\s+$/, ""));
  return lines.join("\n").trim().slice(0, 1500);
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
      const message = cleanStderr(stderr);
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

// ---------- picking where code runs ----------
// JavaScript runs in the local sandbox when this Node supports it; every other
// language (and JavaScript too, if the local sandbox can't start) goes to Judge0.
async function execute(code, language, input, timeLimitMs = TIME_LIMIT_MS, deadline = Infinity) {
  const lang = languageOrDefault(language);
  if (lang === "javascript" && (await isAvailable())) {
    const release = await slot();
    try {
      if (Date.now() >= deadline) return { ok: false, reason: "outoftime" };
      return await runOnce(code, input, Math.min(timeLimitMs, Math.max(100, deadline - Date.now())));
    } finally {
      release();
    }
  }
  if (await judge0.supports(lang)) {
    return judge0.run({ code, language: lang, stdin: input, timeLimitMs, deadline });
  }
  return { ok: false, reason: "unavailable", message: `${labelOf(lang)} can't be run on this server.` };
}

// Our language ids that can be run right now, in the editor's order.
async function runnableLanguages() {
  const set = new Set(await judge0.supportedLanguages());
  if (await isAvailable()) set.add("javascript");
  return LANGUAGES.map((l) => l.id).filter((id) => set.has(id));
}
async function canRun(language) {
  return (await runnableLanguages()).includes(languageOrDefault(language));
}

// Runs the first test alone: if the code doesn't even compile, the other tests
// are skipped instead of compiling the same broken code again and again.
async function runAll(code, language, tests, timeLimitMs, deadline) {
  const first = await execute(code, language, tests[0].input, timeLimitMs, deadline);
  if (first.reason === "compile") return tests.map(() => first);
  const rest = await Promise.all(tests.slice(1).map((t) => execute(code, language, t.input, timeLimitMs, deadline)));
  return [first, ...rest];
}
const couldNotRun = (rs) => rs.some((r) => r.reason === "unavailable" || r.reason === "outoftime");

/**
 * Runs `code` on every test case.
 * @returns {{passed:number,total:number}|{error:string}}  error means "couldn't
 * run it" (not a wrong answer), so the caller should leave it for a teacher.
 */
async function runTests(code, testCases, { timeLimitMs = TIME_LIMIT_MS, deadline = Infinity, language } = {}) {
  const tests = cleanTestCases(testCases);
  if (tests.length === 0) return { error: "no test cases" };
  if (!(await canRun(language))) return { error: "sandbox unavailable" };
  if (Date.now() >= deadline) return { error: "out of time" };

  const results = await runAll(code, language, tests, timeLimitMs, deadline);
  if (couldNotRun(results)) return { error: "sandbox unavailable" };
  const passed = results.filter((r, i) => r.ok && sameOutput(r.stdout, tests[i].expectedOutput)).length;
  return { passed, total: tests.length };
}

/**
 * "Run on examples": runs the code on the given (visible) tests and says what
 * happened on each, including the compile or runtime error. Never marks anything.
 * @returns {{ results: {input,expectedOutput,passed,actual,reason?,message?}[] } | { error: string }}
 */
async function runExamples(code, testCases, { timeLimitMs = TIME_LIMIT_MS, deadline = Infinity, language } = {}) {
  const tests = cleanTestCases(testCases);
  if (tests.length === 0) return { error: "no test cases" };
  if (!(await canRun(language))) return { error: "sandbox unavailable" };

  const raw = await runAll(code, language, tests, timeLimitMs, deadline);
  if (raw.some((r) => r.reason === "unavailable")) return { error: "sandbox unavailable" };
  const results = tests.map((t, i) => {
    const r = raw[i];
    if (r.reason === "outoftime") return { input: t.input, expectedOutput: t.expectedOutput, passed: false, actual: "", reason: "timeout" };
    const row = { input: t.input, expectedOutput: t.expectedOutput, passed: r.ok && sameOutput(r.stdout, t.expectedOutput), actual: r.ok ? r.stdout.slice(0, 1000) : "" };
    if (!r.ok) {
      row.reason = r.reason;
      if (r.message) row.message = r.message;
    }
    return row;
  });
  return { results };
}

/**
 * A free "Run" with the student's own input: shows the program's output or its
 * compile / runtime error. Never marks anything.
 * @returns {{ ok, stdout, reason?, message? } | { error: string }}
 */
async function runCustom(code, input, { timeLimitMs = TIME_LIMIT_MS, deadline = Infinity, language } = {}) {
  if (!(await canRun(language))) return { error: "sandbox unavailable" };
  const r = await execute(code, language, String(input || "").slice(0, MAX_FIELD), timeLimitMs, deadline);
  if (r.reason === "unavailable" || r.reason === "outoftime") return { error: "sandbox unavailable", message: r.message };
  return { ok: !!r.ok, stdout: r.ok ? String(r.stdout).slice(0, 4000) : String(r.stdout || "").slice(0, 4000), reason: r.reason, message: r.message };
}

module.exports = {
  runExamples,
  runCustom,
  execute,
  canRun,
  runnableLanguages,
  cleanTestCases,
  normalizeOutput,
  sameOutput,
  runOnce,
  runTests,
  isAvailable,
  MAX_TESTS,
};
