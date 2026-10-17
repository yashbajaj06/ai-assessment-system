const { test } = require("node:test");
const assert = require("node:assert/strict");

// Must be set before the app loads (each test file runs in its own process).
process.env.CLIENT_URL = "https://my-app.vercel.app/, https://exams.example.com";

const { app, request } = require("./helpers");

const preflight = (origin) =>
  request(app).options("/api/health").set("Origin", origin).set("Access-Control-Request-Method", "GET");

test("CLIENT_URL can hold several addresses, with or without a trailing slash", async () => {
  for (const origin of ["https://my-app.vercel.app", "https://exams.example.com"]) {
    const res = await preflight(origin);
    assert.equal(res.headers["access-control-allow-origin"], origin, origin);
  }
});

test("any other website is not given CORS access", async () => {
  const res = await preflight("https://evil.example.com");
  assert.equal(res.headers["access-control-allow-origin"], undefined);
});

test("the health check works with no Origin header (what the host's monitor sends)", async () => {
  const res = await request(app).get("/api/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
});
