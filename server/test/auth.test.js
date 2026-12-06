const { test } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { app, request, makeUser, auth } = require("./helpers");
const { Users } = require("../models");

// Solves the arithmetic captcha the same way a person would.
async function captcha() {
  const r = await request(app).get("/api/auth/captcha");
  const m = r.body.question.match(/(\d+) ([+-]) (\d+)/);
  const a = Number(m[1]);
  const b = Number(m[3]);
  return { captchaId: r.body.captchaId, captchaAnswer: String(m[2] === "+" ? a + b : a - b) };
}

async function login(body) {
  return request(app)
    .post("/api/auth/login")
    .send({ ...(await captcha()), ...body });
}

let n = 0;
function account(extra = {}) {
  n += 1;
  const email = `login${n}-${Date.now()}@example.com`;
  const user = Users.insert({
    name: "Login Test",
    email,
    password: bcrypt.hashSync("correct horse 9", 4),
    role: "user",
    isDisabled: false,
    tokenVersion: 0,
    failedLoginAttempts: 0,
    lockUntil: null,
    ...extra,
  });
  return { user, email };
}

// ---------- captcha ----------
test("login needs a correct captcha, and each captcha works once", async () => {
  const { email } = account();
  const none = await request(app).post("/api/auth/login").send({ email, password: "correct horse 9" });
  assert.equal(none.status, 400);

  const wrong = await request(app).post("/api/auth/login").send({ email, password: "correct horse 9", captchaId: "x", captchaAnswer: "1" });
  assert.equal(wrong.status, 400);

  const c = await captcha();
  const ok = await request(app).post("/api/auth/login").send({ email, password: "correct horse 9", ...c });
  assert.equal(ok.status, 200);
  const again = await request(app).post("/api/auth/login").send({ email, password: "correct horse 9", ...c });
  assert.equal(again.status, 400, "a used captcha can't be replayed");
});

test("captcha questions never have a negative answer (phone keypads have no minus)", async () => {
  for (let i = 0; i < 80; i += 1) {
    const r = await request(app).get("/api/auth/captcha");
    const m = r.body.question.match(/(\d+) ([+-]) (\d+)/);
    assert.ok(m, r.body.question);
    if (m[2] === "-") assert.ok(Number(m[1]) >= Number(m[3]), r.body.question);
  }
});

// ---------- no account enumeration ----------
test("a wrong password and an unknown email get exactly the same answer", async () => {
  const { email } = account();
  const real = await login({ email, password: "nope" });
  const ghost = await login({ email: "nobody-here@example.com", password: "nope" });
  assert.equal(real.status, 401);
  assert.equal(ghost.status, 401);
  assert.equal(real.body.message, ghost.body.message);
  assert.match(real.body.message, /^Invalid email, Candidate ID or password\./);
});

test("the lock-out behaves identically for real and unknown emails", async () => {
  const { email } = account();
  const ghostEmail = `ghost-${Date.now()}@example.com`;
  const seen = { real: [], ghost: [] };
  for (let i = 0; i < 7; i += 1) {
    const r = await login({ email, password: "wrong" });
    const g = await login({ email: ghostEmail, password: "wrong" });
    seen.real.push([r.status, r.body.message]);
    seen.ghost.push([g.status, g.body.message]);
  }
  assert.deepEqual(seen.real, seen.ghost);
  assert.deepEqual(seen.real.slice(0, 4).map((x) => x[0]), [401, 401, 401, 401]);
  assert.equal(seen.real[4][0], 423, "locks on the fifth failure");
  assert.match(seen.real[4][1], /Too many failed attempts/);
  assert.equal(seen.real[6][0], 423);
  // locked means even the right password is refused for now
  const right = await login({ email, password: "correct horse 9" });
  assert.equal(right.status, 423);
});

test("an expired lock starts a fresh count and a good login clears the counter", async () => {
  const locked = account({ failedLoginAttempts: 5, lockUntil: new Date(Date.now() - 1000).toISOString() });
  const bad = await login({ email: locked.email, password: "wrong" });
  assert.equal(bad.status, 401, "one wrong try after an expired lock isn't an instant re-lock");
  assert.equal(Users.findById(locked.user._id).failedLoginAttempts, 1);
  const good = await login({ email: locked.email, password: "correct horse 9" });
  assert.equal(good.status, 200);
  assert.equal(Users.findById(locked.user._id).failedLoginAttempts, 0);
});

test("a disabled account is only revealed to someone who knows the password", async () => {
  const { email } = account({ isDisabled: true });
  const wrong = await login({ email, password: "nope" });
  assert.equal(wrong.status, 401);
  assert.match(wrong.body.message, /^Invalid email, Candidate ID or password\./);
  const right = await login({ email, password: "correct horse 9" });
  assert.equal(right.status, 403);
});

test("malformed login bodies are a clean 400, never a crash", async () => {
  for (const body of [{}, { email: 5, password: "x" }, { email: "a@b.co", password: ["x"] }, { email: {}, password: {} }, { email: "", password: "" }]) {
    const r = await login(body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

// ---------- success + remember me ----------
test("login ignores case and spaces around the email and never returns the password hash", async () => {
  const { email } = account();
  const r = await login({ email: `  ${email.toUpperCase()}  `, password: "correct horse 9" });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.email, email);
  assert.equal(JSON.stringify(r.body).includes("password"), false);
  assert.equal(JSON.stringify(r.body).includes("$2"), false);
  assert.equal((await request(app).get("/api/auth/me").set(auth(r.body.token))).status, 200);
});

test("'Remember me' keeps the session 30 days; otherwise one day", async () => {
  const { email } = account();
  const days = (token) => {
    const p = jwt.decode(token);
    return Math.round((p.exp - p.iat) / 86400);
  };
  assert.equal(days((await login({ email, password: "correct horse 9", remember: true })).body.token), 30);
  assert.equal(days((await login({ email, password: "correct horse 9", remember: false })).body.token), 1);
  assert.equal(days((await login({ email, password: "correct horse 9" })).body.token), 1);
  assert.equal(days((await login({ email, password: "correct horse 9", remember: "true" })).body.token), 1, "only a real boolean counts");
});

test("the auth rate limit still protects the login route when switched on", async () => {
  process.env.TEST_RATE_LIMITS = "1";
  try {
    let limited = 0;
    for (let i = 0; i < 45; i += 1) {
      const r = await request(app).post("/api/auth/login").send({ email: "a@b.co", password: "x" });
      if (r.status === 429) limited += 1;
    }
    assert.ok(limited >= 4, `expected 429s, got ${limited}`);
  } finally {
    delete process.env.TEST_RATE_LIMITS;
  }
});

// ---------- Sign in with Google ----------
const googleAuth = require("../services/googleAuth");
const post = (body) => request(app).post("/api/auth/google").send(body);

// Runs `fn` with Google's verification replaced by a fixed answer.
async function withGoogle(profileOrError, fn) {
  const original = googleAuth.verifyCredential;
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  googleAuth.verifyCredential = async () => {
    if (profileOrError instanceof Error) throw profileOrError;
    return profileOrError;
  };
  try {
    return await fn();
  } finally {
    googleAuth.verifyCredential = original;
    process.env.GOOGLE_CLIENT_ID = "";
  }
}
const profile = (extra = {}) => ({ sub: `sub-${Math.random()}`, email: `g${Date.now()}${Math.floor(Math.random() * 1e6)}@gmail.com`, emailVerified: true, name: "Gina Google", ...extra });

test("Google sign-in is off until a client id is configured", async () => {
  assert.equal((await post({ credential: "x" })).status, 503);
  assert.equal((await request(app).get("/api/auth/config")).body.googleClientId, null);
  process.env.GOOGLE_CLIENT_ID = "abc.apps.googleusercontent.com";
  try {
    assert.equal((await request(app).get("/api/auth/config")).body.googleClientId, "abc.apps.googleusercontent.com");
  } finally {
    process.env.GOOGLE_CLIENT_ID = "";
  }
});

test("a new Google user gets a normal, verified 'user' account and can use the app", async () => {
  const p = profile();
  const r = await withGoogle(p, () => post({ credential: "tok" }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.email, p.email);
  assert.equal(r.body.user.role, "trainer");
  assert.equal(r.body.user.isEmailVerified, true);
  assert.equal(r.body.user.name, "Gina Google");
  assert.equal((await request(app).get("/api/auth/me").set(auth(r.body.token))).status, 200);
  // nobody knows the placeholder password
  assert.equal((await login({ email: p.email, password: "anything" })).status, 401);
  assert.equal(Users.findOne((u) => u.email === p.email).authProvider, "google");
});

test("signing in with Google again, or with a differently-cased email, reuses the same account", async () => {
  const p = profile();
  const first = await withGoogle(p, () => post({ credential: "tok" }));
  const again = await withGoogle({ ...p, email: p.email.toUpperCase().replace("@GMAIL.COM", "@gmail.com") }, () => post({ credential: "tok" }));
  assert.equal(first.body.user.id, again.body.user.id);
});

test("a Google email that matches an existing account logs into it and keeps its role", async () => {
  const { email } = account({ role: "admin", isEmailVerified: false });
  const r = await withGoogle(profile({ email }), () => post({ credential: "tok" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, "admin");
  assert.equal(r.body.user.isEmailVerified, true);
  assert.equal(Users.find((u) => u.email === email).length, 1, "no duplicate account");
  // its own password still works
  assert.equal((await login({ email, password: "correct horse 9" })).status, 200);
});

test("Google sign-in refuses disabled accounts, unverified emails, a different Google account, and bad tokens", async () => {
  const dis = account({ isDisabled: true });
  assert.equal((await withGoogle(profile({ email: dis.email }), () => post({ credential: "tok" }))).status, 403);

  assert.equal((await withGoogle(profile({ emailVerified: false }), () => post({ credential: "tok" }))).status, 401);
  assert.equal((await withGoogle(profile({ email: "" }), () => post({ credential: "tok" }))).status, 401);

  const linked = account({ googleId: "the-real-sub" });
  assert.equal((await withGoogle(profile({ email: linked.email, sub: "someone-else" }), () => post({ credential: "tok" }))).status, 401);
  assert.equal((await withGoogle(profile({ email: linked.email, sub: "the-real-sub" }), () => post({ credential: "tok" }))).status, 200);

  const bad = await withGoogle(new Error("Wrong recipient, payload audience != requiredAudience"), () => post({ credential: "tok" }));
  assert.equal(bad.status, 401);
  assert.doesNotMatch(bad.body.message, /audience/i, "internal reasons are not shown");
});

test("Google sign-in validates the request and honours 'remember me'", async () => {
  process.env.GOOGLE_CLIENT_ID = "x.apps.googleusercontent.com";
  try {
    for (const body of [{}, { credential: 5 }, { credential: "" }, { credential: "a".repeat(5000) }]) {
      assert.equal((await post(body)).status, 400, JSON.stringify(body).slice(0, 40));
    }
  } finally {
    process.env.GOOGLE_CLIENT_ID = "";
  }
  const days = (t) => Math.round((jwt.decode(t).exp - jwt.decode(t).iat) / 86400);
  const p = profile();
  assert.equal(days((await withGoogle(p, () => post({ credential: "t", remember: true }))).body.token), 30);
  assert.equal(days((await withGoogle(p, () => post({ credential: "t" }))).body.token), 1);
});

test("the real verifier rejects a token that isn't a genuine Google ID token", async () => {
  process.env.GOOGLE_CLIENT_ID = "real.apps.googleusercontent.com";
  try {
    await assert.rejects(googleAuth.verifyCredential("not.a.jwt"));
    await assert.rejects(googleAuth.verifyCredential("garbage"));
    const forged = [{ alg: "none" }, { iss: "https://accounts.google.com", aud: "real.apps.googleusercontent.com", email: "admin@x.com", email_verified: true }]
      .map((o) => Buffer.from(JSON.stringify(o)).toString("base64url"))
      .join(".") + ".";
    await assert.rejects(googleAuth.verifyCredential(forged), "an unsigned token must never be accepted");
  } finally {
    process.env.GOOGLE_CLIENT_ID = "";
  }
});
