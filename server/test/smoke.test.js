const { test } = require("node:test");
const assert = require("node:assert/strict");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");

test("health endpoint answers", async () => {
  const res = await request(app).get("/api/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
});

test("history requires login", async () => {
  const res = await request(app).get("/api/assessments/history");
  assert.equal(res.status, 401);
});

test("admin routes reject a normal user and accept an admin", async () => {
  const { token } = makeUser("user");
  const denied = await request(app).get("/api/admin/stats").set(auth(token));
  assert.equal(denied.status, 403);
  const admin = makeUser("admin");
  const ok = await request(app).get("/api/admin/stats").set(auth(admin.token));
  assert.equal(ok.status, 200);
});

test("PDF and DOCX export produce real files", async () => {
  const pdf = await request(app)
    .post("/api/assessments/export/pdf")
    .send({ assessment: samplePayload() })
    .buffer(true)
    .parse((res, cb) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");

  const docx = await request(app)
    .post("/api/assessments/export/docx")
    .send({ assessment: samplePayload() })
    .buffer(true)
    .parse((res, cb) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
  assert.equal(docx.status, 200);
  assert.equal(docx.body.subarray(0, 2).toString(), "PK"); // zip container
});
