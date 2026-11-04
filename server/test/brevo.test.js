const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers");
const emailService = require("../services/emailService");

test("with BREVO_API_KEY, mail goes out through Brevo's web API", async () => {
  process.env.BREVO_API_KEY = "test-key";
  process.env.EMAIL_FROM = "My App <me@example.com>";
  const realFetch = global.fetch;
  let seen;
  global.fetch = async (url, opts) => {
    seen = { url, opts, body: JSON.parse(opts.body) };
    return { ok: true, status: 201, json: async () => ({}) };
  };
  try {
    assert.equal(emailService.isConfigured(), true);
    const out = await emailService.sendPasswordResetEmail({ name: "A", email: "a@example.com" }, "https://x/reset/1");
    assert.equal(out.delivered, true);
    assert.equal(out.mode, "brevo");
    assert.equal(seen.url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(seen.opts.headers["api-key"], "test-key");
    assert.deepEqual(seen.body.sender, { name: "My App", email: "me@example.com" });
    assert.equal(seen.body.to[0].email, "a@example.com");
    assert.match(seen.body.textContent, /reset\/1/);
  } finally {
    global.fetch = realFetch;
    delete process.env.BREVO_API_KEY;
  }
});

test("a Brevo failure never breaks the request", async () => {
  process.env.BREVO_API_KEY = "bad";
  const realFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: "Key not found" }) });
  try {
    const out = await emailService.sendPasswordResetEmail({ name: "A", email: "a@example.com" }, "https://x/r");
    assert.equal(out.delivered, false);
  } finally {
    global.fetch = realFetch;
    delete process.env.BREVO_API_KEY;
  }
});
