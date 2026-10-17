const { test } = require("node:test");
const assert = require("node:assert/strict");
const runner = require("../services/codeRunner");

test("test cases are cleaned: blank expected output dropped, capped, hidden coerced", () => {
  const cleaned = runner.cleanTestCases([
    { input: "1", expectedOutput: "2" },
    { input: "x", expectedOutput: "   " },
    { input: 5, expectedOutput: 10, hidden: "true" },
    null,
    "junk",
    { expectedOutput: "ok" },
  ]);
  assert.deepEqual(cleaned, [
    { input: "1", expectedOutput: "2", hidden: false },
    { input: "5", expectedOutput: "10", hidden: true },
    { input: "", expectedOutput: "ok", hidden: false },
  ]);
  assert.deepEqual(runner.cleanTestCases("nope"), []);
  assert.equal(runner.cleanTestCases(Array.from({ length: 50 }, () => ({ input: "", expectedOutput: "1" }))).length, runner.MAX_TESTS);
  assert.equal(runner.cleanTestCases([{ input: "a".repeat(9000), expectedOutput: "b".repeat(9000) }])[0].input.length, 2000);
});

test("output comparison ignores trailing spaces, CRLF and outer blank lines only", () => {
  assert.equal(runner.sameOutput("4\n", "4"), true);
  assert.equal(runner.sameOutput("a  \r\nb\r\n\r\n", "a\nb"), true);
  assert.equal(runner.sameOutput("\n\n4", "4"), true);
  assert.equal(runner.sameOutput("1 2", "1  2"), false);
  assert.equal(runner.sameOutput("A", "a"), false);
  assert.equal(runner.sameOutput("1\n2", "1\n\n2"), false);
});

test("a program can read its input from `input` or from stdin", async () => {
  const a = await runner.runOnce("console.log(Number(input.trim()) * 2)", "21\n");
  assert.deepEqual(a, { ok: true, stdout: "42\n" });
  const b = await runner.runOnce('console.log(require("fs").readFileSync(0, "utf8").toUpperCase())', "abc");
  assert.equal(b.stdout.trim(), "ABC");
  const c = await runner.runOnce('process.stdin.on("data", d => console.log("got " + String(d).trim()))', "hey");
  assert.equal(c.stdout.trim(), "got hey");
});

test("student code cannot read files, start processes or see the environment", async () => {
  const read = await runner.runOnce('console.log(require("fs").readFileSync(__filename || "/etc/passwd", "utf8"))', "");
  assert.equal(read.ok, false);
  const passwd = await runner.runOnce('console.log(require("fs").readFileSync("/etc/passwd", "utf8").length)', "");
  assert.equal(passwd.ok, false);
  const write = await runner.runOnce('require("fs").writeFileSync("/tmp/pwned-by-student", "x")', "");
  assert.equal(write.ok, false);
  assert.equal(require("fs").existsSync("/tmp/pwned-by-student"), false);
  const spawn = await runner.runOnce('require("child_process").execSync("id"); console.log("ran")', "");
  assert.equal(spawn.ok, false);
  const escape = await runner.runOnce('console.log(process.constructor.constructor("return process")().mainModule.require("child_process").execSync("id") + "")', "");
  assert.equal(escape.ok, false);
  const env = await runner.runOnce("console.log(JSON.stringify(process.env))", "");
  assert.equal(env.stdout.trim(), "{}");
});

test("infinite loops, runaway output, memory hogs and syntax errors are contained", async () => {
  assert.deepEqual(await runner.runOnce("while (true) {}", "", 400), { ok: false, reason: "timeout" });
  // Under load the child can run out of memory before the output cap is reached; either way it fails.
  const flood = await runner.runOnce('while (true) console.log("x".repeat(1000))', "");
  assert.equal(flood.ok, false);
  assert.ok(["output", "error"].includes(flood.reason));
  assert.equal((await runner.runOnce("const a = []; while (true) a.push(new Array(1e6).fill(1))", "")).ok, false);
  assert.equal((await runner.runOnce("this is not javascript", "")).ok, false);
  assert.equal((await runner.runOnce('throw new Error("boom")', "")).ok, false);
});

test("runTests counts passed tests and treats a crash as a failed test", async () => {
  const tests = [
    { input: "2", expectedOutput: "4" },
    { input: "5", expectedOutput: "10" },
    { input: "0", expectedOutput: "0" },
  ];
  assert.deepEqual(await runner.runTests("console.log(Number(input) * 2)", tests), { passed: 3, total: 3 });
  assert.deepEqual(await runner.runTests('if (input.trim() === "5") throw new Error("x"); console.log(Number(input) * 2)', tests), { passed: 2, total: 3 });
  assert.deepEqual(await runner.runTests("console.log(1)", tests), { passed: 0, total: 3 });
});

test("runTests reports 'couldn't run' rather than a score when there is nothing to run", async () => {
  assert.ok((await runner.runTests("console.log(1)", [])).error);
  assert.ok((await runner.runTests("console.log(1)", [{ input: "", expectedOutput: "  " }])).error);
  const late = await runner.runTests("console.log(1)", [{ input: "", expectedOutput: "1" }], { deadline: Date.now() - 1 });
  assert.equal(late.error, "out of time");
});
