/**
 * judge0.js
 * Runs student code in languages other than JavaScript by handing it to a
 * Judge0 server (https://judge0.com) - a service built to run untrusted code in
 * an isolated sandbox. The code never runs on this server.
 *
 * Point it at any Judge0 with environment variables:
 *   JUDGE0_URL          base address, e.g. https://judge0-ce.p.rapidapi.com or your own server
 *   JUDGE0_KEY          RapidAPI key (only for the RapidAPI-hosted Judge0)
 *   JUDGE0_AUTH_TOKEN   X-Auth-Token (only if your own Judge0 asks for one)
 * With no JUDGE0_URL, only JavaScript can be run (by the local sandbox).
 *
 * It works the way every Judge0 allows: submit, then poll for the result.
 * Judge0's language ids change between versions, so they are looked up from the
 * server's own /languages list rather than hard-coded.
 */
const MAX_TEXT = 2000; // longest compile/runtime error text passed on
const MAX_STDOUT = 100 * 1024;
const PARALLEL = 3;
const LANG_TTL_MS = 60 * 60 * 1000;
const LANG_RETRY_MS = 30 * 1000;
const HTTP_TIMEOUT_MS = 8000;

// Our language id -> the name Judge0 uses. The newest matching version wins.
const NAME_PATTERNS = {
  javascript: /^JavaScript/i,
  python: /^Python \(3/i,
  java: /^Java \(/i,
  cpp: /^C\+\+ \(GCC/i,
  c: /^C \(GCC/i,
  csharp: /^C# \(/i,
  typescript: /^TypeScript/i,
  go: /^Go \(/i,
  rust: /^Rust \(/i,
  kotlin: /^Kotlin/i,
  swift: /^Swift/i,
  php: /^PHP/i,
  ruby: /^Ruby/i,
  scala: /^Scala/i,
  dart: /^Dart/i,
  r: /^R \(/i,
  sql: /^SQL/i,
  shell: /^Bash/i,
};

// CPU seconds per run. JVM languages and C# need longer just to start.
const CPU_SECONDS = { java: 5, kotlin: 5, scala: 5, csharp: 4, swift: 4, rust: 4, typescript: 4 };

const config = () => ({
  url: String(process.env.JUDGE0_URL || "").trim().replace(/\/+$/, ""),
  key: String(process.env.JUDGE0_KEY || "").trim(),
  token: String(process.env.JUDGE0_AUTH_TOKEN || "").trim(),
});

const isConfigured = () => config().url !== "";

function headers() {
  const { url, key, token } = config();
  const h = { "Content-Type": "application/json", Accept: "application/json" };
  if (token) h["X-Auth-Token"] = token;
  if (key) {
    h["X-RapidAPI-Key"] = key;
    try {
      h["X-RapidAPI-Host"] = new URL(url).host;
    } catch {
      /* a bad URL fails on the request itself */
    }
  }
  return h;
}

async function call(path, { method = "GET", body, timeoutMs = HTTP_TIMEOUT_MS } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(config().url + path, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- which languages this Judge0 can run ----------
let langCache = { at: 0, ttl: 0, map: new Map(), configKey: "" };
let langLoading = null;

async function loadLanguages() {
  const c = config();
  const stamp = c.url + "|" + c.key + "|" + c.token;
  if (langCache.configKey === stamp && Date.now() - langCache.at < langCache.ttl) return langCache.map;
  if (langLoading) return langLoading;
  langLoading = (async () => {
    const map = new Map();
    let ttl = LANG_RETRY_MS;
    try {
      const r = await call("/languages");
      if (r.status === 200 && Array.isArray(r.json)) {
        for (const [ours, pattern] of Object.entries(NAME_PATTERNS)) {
          const matches = r.json.filter((l) => l && typeof l.name === "string" && pattern.test(l.name) && Number.isInteger(l.id));
          if (matches.length) map.set(ours, matches.reduce((a, b) => (b.id > a.id ? b : a)).id);
        }
        ttl = LANG_TTL_MS;
      }
    } catch {
      /* unreachable: try again shortly */
    }
    langCache = { at: Date.now(), ttl, map, configKey: stamp };
    return map;
  })().finally(() => {
    langLoading = null;
  });
  return langLoading;
}

// Our language ids this Judge0 can run (empty when it isn't set up or can't be reached).
async function supportedLanguages() {
  if (!isConfigured()) return [];
  return [...(await loadLanguages()).keys()];
}
async function supports(language) {
  if (!isConfigured()) return false;
  return (await loadLanguages()).has(language);
}

// ---------- running ----------
const b64 = (s) => Buffer.from(String(s), "utf8").toString("base64");
const unb64 = (s) => (typeof s === "string" && s ? Buffer.from(s, "base64").toString("utf8") : "");

let active = 0;
const waiting = [];
function slot() {
  return new Promise((resolve) => {
    const go = () => {
      active += 1;
      resolve(() => {
        active -= 1;
        const next = waiting.shift();
        if (next) next();
      });
    };
    if (active < PARALLEL) go();
    else waiting.push(go);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cap = (s) => String(s || "").replace(/\s+$/, "").slice(0, MAX_TEXT);

// Turns a Judge0 result into the same shape the local runner gives:
//   { ok:true, stdout }   or   { ok:false, reason, message, stdout }
// reasons: "compile" | "error" | "timeout" | "output" | "unavailable"
function normalize(r) {
  const id = r && r.status && r.status.id;
  const stdout = unb64(r.stdout);
  const stderr = unb64(r.stderr);
  const compile = unb64(r.compile_output);
  const note = unb64(r.message);
  if (id === 3 || id === 4) {
    if (stdout.length > MAX_STDOUT) return { ok: false, reason: "output", stdout: "" };
    return { ok: true, stdout, stderr: cap(stderr) };
  }
  if (id === 5) return { ok: false, reason: "timeout", stdout };
  if (id === 6) return { ok: false, reason: "compile", message: cap(compile || note || "Compilation failed."), stdout };
  if ((id >= 7 && id <= 12) || id === 14) {
    return { ok: false, reason: "error", message: cap(stderr || note || (r.status && r.status.description) || "The program crashed."), stdout };
  }
  return { ok: false, reason: "unavailable", message: "The code runner had a problem. Try again." };
}

/**
 * Runs `code` once on `stdin`.
 * @returns the normalized result above; reason "unavailable" means "couldn't run
 * it" (not a wrong answer), so the caller should leave the answer for a teacher.
 */
async function run({ code, language, stdin = "", timeLimitMs = 2000, deadline = Infinity }) {
  if (!isConfigured()) return { ok: false, reason: "unavailable", message: "No code runner is set up." };
  const ids = await loadLanguages();
  const languageId = ids.get(language);
  if (!languageId) return { ok: false, reason: "unavailable", message: "This language can't be run on this server." };

  const release = await slot();
  try {
    const cpu = Math.max(CPU_SECONDS[language] || 3, Math.ceil(timeLimitMs / 1000));
    const created = await call("/submissions?base64_encoded=true&wait=false", {
      method: "POST",
      body: {
        source_code: b64(code),
        language_id: languageId,
        stdin: b64(stdin),
        cpu_time_limit: cpu,
        wall_time_limit: cpu * 2 + 2,
        memory_limit: 256000,
      },
    });
    const token = created.json && created.json.token;
    if (created.status === 429 || created.status === 503) return { ok: false, reason: "unavailable", message: "The code runner is busy. Try again in a moment." };
    if (!token || (created.status !== 201 && created.status !== 200)) {
      return { ok: false, reason: "unavailable", message: "The code runner didn't accept the code." };
    }

    let wait = 350;
    for (;;) {
      if (Date.now() >= deadline) return { ok: false, reason: "unavailable", message: "The code runner took too long. Try again." };
      await sleep(wait);
      wait = Math.min(wait + 250, 1200);
      const got = await call(`/submissions/${encodeURIComponent(token)}?base64_encoded=true&fields=stdout,stderr,compile_output,message,status`);
      if (got.status !== 200 || !got.json || !got.json.status) {
        if (got.status === 429 || got.status >= 500) return { ok: false, reason: "unavailable", message: "The code runner is busy. Try again in a moment." };
        return { ok: false, reason: "unavailable", message: "The code runner gave no answer." };
      }
      if (got.json.status.id > 2) return normalize(got.json);
    }
  } catch {
    return { ok: false, reason: "unavailable", message: "Could not reach the code runner." };
  } finally {
    release();
  }
}

// For tests: forget what was learned about the server.
function reset() {
  langCache = { at: 0, ttl: 0, map: new Map(), configKey: "" };
  langLoading = null;
}

module.exports = { isConfigured, supportedLanguages, supports, run, reset, NAME_PATTERNS };
