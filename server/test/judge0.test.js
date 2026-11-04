require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const { startMockJudge0 } = require("./mockJudge0");
const judge0 = require("../services/judge0");
const codeRunner = require("../services/codeRunner");

const saved = {};
function useJudge(env) {
  for (const k of ["JUDGE0_URL", "JUDGE0_KEY", "JUDGE0_AUTH_TOKEN"]) {
    if (!(k in saved)) saved[k] = process.env[k];
    if (k in env) process.env[k] = env[k];
    else delete process.env[k];
  }
  judge0.reset();
}
test.afterEach(() => useJudge({}));

test("judge0: not configured means nothing but JavaScript can run", async () => {
  useJudge({});
  assert.equal(judge0.isConfigured(), false);
  assert.deepEqual(await judge0.supportedLanguages(), []);
  assert.deepEqual(await codeRunner.runnableLanguages(), ["javascript"]);
  const r = await judge0.run({ code: "print(1)", language: "python", stdin: "" });
  assert.equal(r.reason, "unavailable");
});

test("judge0: finds each language by name and picks the newest version", async () => {
  const mock = await startMockJudge0();
  useJudge({ JUDGE0_URL: mock.url });
  try {
    const langs = await judge0.supportedLanguages();
    for (const id of ["javascript", "python", "java", "cpp", "c", "sql", "shell"]) assert.ok(langs.includes(id), id);
    assert.equal(langs.includes("swift"), false); // this server doesn't offer it
    await judge0.run({ code: "print(1)", language: "python", stdin: "3" });
    assert.equal(mock.seen.bodies.at(-1).language_id, 92); // Python 3.11, not 3.8 or 2.7
    await judge0.run({ code: "class Main {}", language: "java", stdin: "" });
    assert.equal(mock.seen.bodies.at(-1).language_id, 91); // JDK 17, not 13
    assert.deepEqual(await codeRunner.runnableLanguages(), ["javascript", "python", "java", "cpp", "c", "sql", "shell"]); // in the editor's order
  } finally {
    await mock.stop();
  }
});

test("judge0: a normal run returns the program's output, sending the code as base64 with the right keys", async () => {
  const mock = await startMockJudge0();
  useJudge({ JUDGE0_URL: mock.url, JUDGE0_KEY: "rapid-key", JUDGE0_AUTH_TOKEN: "tok" });
  try {
    const r = await judge0.run({ code: "n = int(input())\nprint(n * 2)", language: "python", stdin: "21" });
    assert.deepEqual(r, { ok: true, stdout: "42\n", stderr: "" });
    const body = mock.seen.bodies.at(-1);
    assert.equal(Buffer.from(body.source_code, "base64").toString(), "n = int(input())\nprint(n * 2)");
    assert.equal(Buffer.from(body.stdin, "base64").toString(), "21");
    assert.ok(body.cpu_time_limit >= 3 && body.memory_limit > 0);
    const h = mock.seen.headers.at(-1);
    assert.equal(h["x-auth-token"], "tok");
    assert.equal(h["x-rapidapi-key"], "rapid-key");
    assert.match(h["x-rapidapi-host"], /^127\.0\.0\.1:/);
  } finally {
    await mock.stop();
  }
});

test("judge0: a compile error, a crash and an endless loop each come back with their own reason and text", async () => {
  const mock = await startMockJudge0();
  useJudge({ JUDGE0_URL: mock.url });
  try {
    const compile = await judge0.run({ code: "COMPILE_ERR", language: "java", stdin: "" });
    assert.equal(compile.ok, false);
    assert.equal(compile.reason, "compile");
    assert.match(compile.message, /';' expected/);

    const crash = await judge0.run({ code: "RUNTIME_ERR", language: "python", stdin: "" });
    assert.equal(crash.reason, "error");
    assert.match(crash.message, /ZeroDivisionError/);

    const slow = await judge0.run({ code: "SLOW", language: "cpp", stdin: "" });
    assert.equal(slow.reason, "timeout");
  } finally {
    await mock.stop();
  }
});

test("judge0: a busy or unreachable server means 'couldn't run it', never a wrong answer", async () => {
  const mock = await startMockJudge0();
  useJudge({ JUDGE0_URL: mock.url });
  try {
    const busy = await judge0.run({ code: "BUSY", language: "python", stdin: "" });
    assert.equal(busy.reason, "unavailable");
  } finally {
    await mock.stop();
  }
  useJudge({ JUDGE0_URL: "http://127.0.0.1:1" }); // nothing listens here
  assert.deepEqual(await judge0.supportedLanguages(), []);
  const down = await judge0.run({ code: "print(1)", language: "python", stdin: "" });
  assert.equal(down.reason, "unavailable");
  assert.deepEqual(await codeRunner.runTests("print(1)", [{ input: "1", expectedOutput: "2" }], { language: "python" }), { error: "sandbox unavailable" });
});

test("judge0: tests, examples and a free run work for another language and show the compile error", async () => {
  const mock = await startMockJudge0();
  useJudge({ JUDGE0_URL: mock.url });
  try {
    const tests = [
      { input: "2", expectedOutput: "4" },
      { input: "5", expectedOutput: "10" },
      { input: "9", expectedOutput: "19" }, // wrong on purpose
    ];
    assert.deepEqual(await codeRunner.runTests("print(int(input())*2)", tests, { language: "python" }), { passed: 2, total: 3 });

    const ex = await codeRunner.runExamples("print(int(input())*2)", tests, { language: "python" });
    assert.deepEqual(ex.results.map((r) => r.passed), [true, true, false]);
    assert.equal(ex.results[2].actual.trim(), "18");

    const before = mock.seen.bodies.length;
    const broken = await codeRunner.runExamples("COMPILE_ERR", tests, { language: "java" });
    assert.equal(broken.results.every((r) => r.reason === "compile" && /expected/.test(r.message)), true);
    assert.equal(mock.seen.bodies.length - before, 1, "broken code is compiled once, not once per test");

    const free = await codeRunner.runCustom("print(int(input())*2)", "8", { language: "python" });
    assert.deepEqual({ ok: free.ok, stdout: free.stdout }, { ok: true, stdout: "16\n" });
    const crash = await codeRunner.runCustom("RUNTIME_ERR", "", { language: "python" });
    assert.equal(crash.ok, false);
    assert.match(crash.message, /ZeroDivisionError/);
  } finally {
    await mock.stop();
  }
});
