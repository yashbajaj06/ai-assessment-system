/**
 * A stand-in for a Judge0 server, used only by the tests. It speaks Judge0's
 * documented API (GET /languages, POST /submissions, GET /submissions/:token,
 * base64 fields, polling) but runs nothing: the "program" is just a marker
 * inside the source code.
 *
 *   COMPILE_ERR  -> status 6 (compilation error)
 *   RUNTIME_ERR  -> status 11 (runtime error) with a traceback on stderr
 *   SLOW         -> status 5 (time limit exceeded)
 *   BUSY         -> the server answers 429 to the submission
 *   anything else-> prints twice the number on stdin (so "double it" tests pass)
 */
const http = require("http");

const LANGUAGES = [
  { id: 43, name: "Plain Text" },
  { id: 46, name: "Bash (5.0.0)" },
  { id: 50, name: "C (GCC 9.2.0)" },
  { id: 54, name: "C++ (GCC 9.2.0)" },
  { id: 62, name: "Java (OpenJDK 13.0.1)" },
  { id: 63, name: "JavaScript (Node.js 12.14.0)" },
  { id: 71, name: "Python (3.8.1)" },
  { id: 70, name: "Python (2.7.17)" },
  { id: 82, name: "SQL (SQLite 3.27.2)" },
  { id: 91, name: "Java (JDK 17.0.6)" },
  { id: 92, name: "Python (3.11.2)" },
];

const b64 = (s) => Buffer.from(String(s), "utf8").toString("base64");
const unb64 = (s) => Buffer.from(String(s || ""), "base64").toString("utf8");

function startMockJudge0() {
  const submissions = new Map();
  const seen = { headers: [], bodies: [] };
  let counter = 0;
  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      seen.headers.push(req.headers);
      const url = new URL(req.url, "http://x");
      if (req.method === "GET" && url.pathname === "/languages") return send(200, LANGUAGES);

      if (req.method === "POST" && url.pathname === "/submissions") {
        const body = JSON.parse(raw || "{}");
        seen.bodies.push(body);
        const source = unb64(body.source_code);
        if (source.includes("BUSY")) return send(429, { error: "too many requests" });
        counter += 1;
        const token = `tok-${counter}`;
        submissions.set(token, { source, stdin: unb64(body.stdin), polls: 0 });
        return send(201, { token });
      }

      const m = req.method === "GET" && url.pathname.match(/^\/submissions\/([^/]+)$/);
      if (m) {
        const job = submissions.get(m[1]);
        if (!job) return send(404, { error: "not found" });
        job.polls += 1;
        if (job.polls < 2) return send(200, { status: { id: 2, description: "Processing" } }); // first poll: still running
        const { source, stdin } = job;
        if (source.includes("COMPILE_ERR")) {
          return send(200, { status: { id: 6, description: "Compilation Error" }, compile_output: b64("Main.java:3: error: ';' expected"), stdout: null, stderr: null });
        }
        if (source.includes("RUNTIME_ERR")) {
          return send(200, {
            status: { id: 11, description: "Runtime Error (NZEC)" },
            stderr: b64('Traceback (most recent call last):\n  File "main.py", line 2, in <module>\nZeroDivisionError: division by zero'),
            stdout: null,
          });
        }
        if (source.includes("SLOW")) return send(200, { status: { id: 5, description: "Time Limit Exceeded" }, stdout: null });
        return send(200, { status: { id: 3, description: "Accepted" }, stdout: b64(`${Number(stdin.trim()) * 2}\n`), stderr: null });
      }
      send(404, { error: "unknown route" });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        seen,
        stop: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

module.exports = { startMockJudge0 };
