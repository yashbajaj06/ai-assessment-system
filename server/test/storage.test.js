const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { app, request, makeUser, auth, samplePayload } = require("./helpers");
const storage = require("../services/storageService");

const binary = (res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

async function saveOne(token, overrides) {
  const res = await request(app)
    .post("/api/assessments/save")
    .set(auth(token))
    .send({ assessment: samplePayload(overrides) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

test("saving stores a PDF and DOCX and returns download paths", async () => {
  const { token } = makeUser();
  const saved = await saveOne(token);
  assert.match(saved.files.pdfUrl, new RegExp(`/api/assessments/${saved.assessmentId}/files/pdf$`));
  assert.match(saved.files.docxUrl, /\/files\/docx$/);
  assert.ok(saved.files.pdfSize > 500);

  const dir = path.join(process.env.UPLOAD_DIR, saved.assessmentId);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["docx.docx", "pdf.pdf"]);
  assert.equal(fs.readFileSync(path.join(dir, "pdf.pdf")).subarray(0, 5).toString(), "%PDF-");
});

test("owner can download both formats; contents are real files", async () => {
  const { token } = makeUser();
  const { assessmentId } = await saveOne(token);

  const pdf = await request(app)
    .get(`/api/assessments/${assessmentId}/files/pdf`)
    .set(auth(token))
    .buffer(true)
    .parse(binary);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers["content-type"], "application/pdf");
  assert.match(pdf.headers["content-disposition"], /sample-topic\.pdf/);
  assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");

  const docx = await request(app)
    .get(`/api/assessments/${assessmentId}/files/docx`)
    .set(auth(token))
    .buffer(true)
    .parse(binary);
  assert.equal(docx.status, 200);
  assert.ok(docx.body.includes("word/document.xml"));
});

test("downloads are owner-only and format-checked", async () => {
  const owner = makeUser();
  const other = makeUser();
  const { assessmentId } = await saveOne(owner.token);

  const anon = await request(app).get(`/api/assessments/${assessmentId}/files/pdf`);
  assert.equal(anon.status, 401);

  const stranger = await request(app).get(`/api/assessments/${assessmentId}/files/pdf`).set(auth(other.token));
  assert.equal(stranger.status, 404);

  const badFormat = await request(app).get(`/api/assessments/${assessmentId}/files/exe`).set(auth(owner.token));
  assert.equal(badFormat.status, 400);
});

test("history and detail never leak storage internals", async () => {
  const { token } = makeUser();
  const { assessmentId } = await saveOne(token);

  const detail = await request(app).get(`/api/assessments/${assessmentId}`).set(auth(token));
  assert.equal(detail.status, 200);
  assert.ok(detail.body.assessment.files.pdfUrl);
  assert.equal(JSON.stringify(detail.body).includes("provider"), false);
  assert.equal(JSON.stringify(detail.body).includes(process.env.UPLOAD_DIR), false);

  const history = await request(app).get("/api/assessments/history").set(auth(token));
  assert.equal(history.status, 200);
  const row = history.body.assessments.find((a) => a._id === assessmentId);
  assert.ok(row.files.docxUrl);
  assert.equal(JSON.stringify(history.body).includes("provider"), false);
});

test("a missing stored file is rebuilt on download", async () => {
  const { token } = makeUser();
  const { assessmentId } = await saveOne(token);
  fs.rmSync(path.join(process.env.UPLOAD_DIR, assessmentId), { recursive: true });

  const res = await request(app)
    .get(`/api/assessments/${assessmentId}/files/pdf`)
    .set(auth(token))
    .buffer(true)
    .parse(binary);
  assert.equal(res.status, 200);
  assert.equal(res.body.subarray(0, 5).toString(), "%PDF-");
  assert.ok(fs.existsSync(path.join(process.env.UPLOAD_DIR, assessmentId, "pdf.pdf")));
});

test("deleting an assessment removes its stored files", async () => {
  const { token } = makeUser();
  const { assessmentId } = await saveOne(token);
  const dir = path.join(process.env.UPLOAD_DIR, assessmentId);
  assert.ok(fs.existsSync(dir));

  const res = await request(app).delete(`/api/assessments/${assessmentId}`).set(auth(token));
  assert.equal(res.status, 200);
  assert.equal(fs.existsSync(dir), false);
});

test("a storage failure does not fail the save, and download recovers once storage works", async () => {
  const { token } = makeUser();
  const original = process.env.UPLOAD_DIR;
  // Point storage at a path that sits under a regular file, so mkdir fails.
  const blocker = path.join(path.dirname(original), "blocker-file");
  fs.writeFileSync(blocker, "x");
  process.env.UPLOAD_DIR = path.join(blocker, "nope");
  let saved;
  try {
    saved = await saveOne(token);
    assert.equal(saved.files, null);
  } finally {
    process.env.UPLOAD_DIR = original;
  }

  const res = await request(app)
    .get(`/api/assessments/${saved.assessmentId}/files/pdf`)
    .set(auth(token))
    .buffer(true)
    .parse(binary);
  assert.equal(res.status, 200);
  assert.equal(res.body.subarray(0, 5).toString(), "%PDF-");
});

test("admin editing a question drops the stale stored files; next download rebuilds", async () => {
  const owner = makeUser();
  const admin = makeUser("admin");
  const { assessmentId } = await saveOne(owner.token);

  const detail = await request(app).get(`/api/assessments/${assessmentId}`).set(auth(owner.token));
  const qid = detail.body.assessment.questions[0]._id;

  const mod = await request(app)
    .patch(`/api/admin/questions/${qid}/moderate`)
    .set(auth(admin.token))
    .send({ action: "edited", edits: { text: "What is 3 + 3?" } });
  assert.equal(mod.status, 200);
  assert.equal(fs.existsSync(path.join(process.env.UPLOAD_DIR, assessmentId)), false);

  const again = await request(app).get(`/api/assessments/${assessmentId}`).set(auth(owner.token));
  assert.equal(again.body.assessment.files, null);

  const dl = await request(app)
    .get(`/api/assessments/${assessmentId}/files/pdf`)
    .set(auth(owner.token))
    .buffer(true)
    .parse(binary);
  assert.equal(dl.status, 200);
  assert.ok(fs.existsSync(path.join(process.env.UPLOAD_DIR, assessmentId, "pdf.pdf")));
});

test("storage refuses unsafe ids and formats", async () => {
  await assert.rejects(() => storage.putFile("../../etc", "pdf", Buffer.from("x")), /Invalid assessment id/);
  await assert.rejects(() => storage.putFile("abc", "exe", Buffer.from("x")), /Unsupported file format/);
  // a tampered meta can never read outside the upload folder
  assert.equal(await storage.getFile({ provider: "local", key: "../../../etc/passwd" }), null);
});

// ---------- Cloudinary provider (network mocked) ----------
test("cloudinary: signature follows the documented scheme", () => {
  const sig = storage.cloudinarySignature({ timestamp: 1315060510, public_id: "sample", ignored: "" }, "abcd");
  const expected = crypto.createHash("sha1").update("public_id=sample&timestamp=1315060510" + "abcd").digest("hex");
  assert.equal(sig, expected);
});

test("cloudinary: upload, fetch and destroy use the signed API", async () => {
  const realFetch = global.fetch;
  const calls = [];
  process.env.CLOUDINARY_URL = "cloudinary://key123:secret456@democloud";
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    if (opts.method === "POST" && String(url).endsWith("/raw/upload")) {
      const publicId = opts.body.get("public_id");
      return {
        ok: true,
        status: 200,
        json: async () => ({ public_id: publicId, secure_url: `https://res.cloudinary.com/democloud/raw/upload/v1/${publicId}` }),
      };
    }
    if (opts.method === "POST" && String(url).endsWith("/raw/destroy")) return { ok: true, status: 200, json: async () => ({ result: "ok" }) };
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from("%PDF-from-cloud") };
  };

  try {
    assert.equal(storage.providerName(), "cloudinary");
    const meta = await storage.putFile("abc123", "pdf", Buffer.from("%PDF-test"));
    assert.equal(meta.provider, "cloudinary");
    assert.match(meta.key, /^aas\/abc123\/pdf-[\w-]{16}\.pdf$/);

    const up = calls[0];
    assert.equal(up.url, "https://api.cloudinary.com/v1_1/democloud/raw/upload");
    assert.equal(up.opts.body.get("api_key"), "key123");
    const ts = up.opts.body.get("timestamp");
    const expectedSig = crypto
      .createHash("sha1")
      .update(`public_id=${meta.key}&timestamp=${ts}secret456`)
      .digest("hex");
    assert.equal(up.opts.body.get("signature"), expectedSig);
    assert.equal(up.opts.body.get("api_secret"), null); // the secret never goes over the wire

    const fetched = await storage.getFile(meta);
    assert.equal(fetched.toString(), "%PDF-from-cloud");

    await storage.removeFile(meta);
    assert.match(calls[calls.length - 1].url, /\/raw\/destroy$/);
  } finally {
    global.fetch = realFetch;
    delete process.env.CLOUDINARY_URL;
  }
});

test("cloudinary: an API error surfaces as a failed upload (save would still succeed)", async () => {
  const realFetch = global.fetch;
  process.env.CLOUDINARY_URL = "cloudinary://k:s@c";
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: "Invalid Signature" } }) });
  try {
    await assert.rejects(() => storage.putFile("abc", "pdf", Buffer.from("x")), /Invalid Signature/);
  } finally {
    global.fetch = realFetch;
    delete process.env.CLOUDINARY_URL;
  }
});
