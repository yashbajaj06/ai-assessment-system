const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { app, request, makeUser, auth, samplePayload, logoDataUrl, LOGO_PNG_BASE64 } = require("./helpers");
const { parseLogo, cleanBranding, fitBox, stripLogo, MAX_LOGO_BYTES } = require("../utils/branding");

const binary = (res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

const withLogo = (extra = {}) => samplePayload({ branding: { instituteName: "Demo Institute", logo: logoDataUrl(), ...extra } });

// ---------- parseLogo / cleanBranding ----------
test("parseLogo reads PNG and JPEG and their real dimensions", () => {
  const png = parseLogo(logoDataUrl("png"));
  assert.deepEqual([png.type, png.width, png.height], ["png", 120, 40]);
  const jpg = parseLogo(logoDataUrl("jpg"));
  assert.deepEqual([jpg.type, jpg.width, jpg.height], ["jpg", 120, 40]);
});

test("parseLogo rejects anything that isn't a genuine small PNG/JPEG", () => {
  const png = Buffer.from(LOGO_PNG_BASE64, "base64");

  assert.throws(() => parseLogo("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), /PNG or JPEG/);
  assert.throws(() => parseLogo("data:image/gif;base64,R0lGODlhAQABAAAAACw="), /PNG or JPEG/);
  assert.throws(() => parseLogo("https://example.com/logo.png"), /PNG or JPEG/);
  assert.throws(() => parseLogo(12345), /must be an image/);

  // declared PNG, but the bytes are plain text
  assert.throws(() => parseLogo(`data:image/png;base64,${Buffer.from("not an image at all").toString("base64")}`), /valid PNG or JPEG/);
  // declared JPEG, but the bytes are a PNG
  assert.throws(() => parseLogo(`data:image/jpeg;base64,${LOGO_PNG_BASE64}`), /doesn't match/);

  // too many bytes (valid PNG signature, padded)
  const big = Buffer.concat([png.subarray(0, 40), Buffer.alloc(MAX_LOGO_BYTES + 10, 1)]);
  assert.throws(() => parseLogo(`data:image/png;base64,${big.toString("base64")}`), /too large/);

  // absurd dimensions (patch the PNG header's width to 9000px)
  const wide = Buffer.from(png);
  wide.writeUInt32BE(9000, 16);
  assert.throws(() => parseLogo(`data:image/png;base64,${wide.toString("base64")}`), /dimensions are too large/);
});

test("cleanBranding trims, caps lengths, validates the logo, and strips it for lists", () => {
  const long = "x".repeat(500);
  const { branding } = cleanBranding({ instituteName: `  ${long}  `, examTitle: " Midterm ", logo: logoDataUrl(), junk: "dropped" });
  assert.equal(branding.instituteName.length, 120);
  assert.equal(branding.examTitle, "Midterm");
  assert.equal(branding.junk, undefined);
  assert.ok(branding.logo.startsWith("data:image/png;base64,"));

  assert.deepEqual(cleanBranding(undefined), { branding: {} });
  assert.match(cleanBranding("nope").error, /must be an object/);
  assert.match(cleanBranding({ logo: "data:image/png;base64,AAAA" }).error, /valid PNG or JPEG/);

  const listed = stripLogo(branding);
  assert.equal(listed.logo, undefined);
  assert.equal(listed.hasLogo, true);
});

test("fitBox keeps aspect ratio and never scales up", () => {
  assert.deepEqual(fitBox(400, 100, 200, 100), { width: 200, height: 50 });
  assert.deepEqual(fitBox(100, 400, 200, 100), { width: 25, height: 100 });
  assert.deepEqual(fitBox(40, 20, 200, 100), { width: 40, height: 20 });
});

// ---------- exports ----------
test("PDF export embeds the logo (PNG and JPEG) and omits it when absent", async () => {
  for (const type of ["png", "jpg"]) {
    const res = await request(app)
      .post("/api/assessments/export/pdf")
      .send({ assessment: withLogo({ logo: logoDataUrl(type) }) })
      .buffer(true)
      .parse(binary);
    assert.equal(res.status, 200, `${type}: ${res.body && res.body.message}`);
    assert.equal(res.body.subarray(0, 5).toString(), "%PDF-");
    assert.ok(res.body.includes("/Subtype /Image"), `${type} logo should be embedded`);
  }

  const plain = await request(app)
    .post("/api/assessments/export/pdf")
    .send({ assessment: samplePayload() })
    .buffer(true)
    .parse(binary);
  assert.equal(plain.body.includes("/Subtype /Image"), false);
});

test("DOCX export embeds the logo and omits it when absent", async () => {
  const withImg = await request(app)
    .post("/api/assessments/export/docx")
    .send({ assessment: withLogo() })
    .buffer(true)
    .parse(binary);
  assert.equal(withImg.status, 200, withImg.body && withImg.body.message);
  assert.ok(withImg.body.includes("word/media/"), "logo should be stored under word/media/");

  const plain = await request(app)
    .post("/api/assessments/export/docx")
    .send({ assessment: samplePayload() })
    .buffer(true)
    .parse(binary);
  assert.equal(plain.body.includes("word/media/"), false);
});

test("a bad logo is refused with a clear 400 on every route that accepts branding", async () => {
  const bad = { instituteName: "X", logo: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" };
  const { token } = makeUser();

  for (const route of ["export/pdf", "export/docx"]) {
    const res = await request(app).post(`/api/assessments/${route}`).send({ assessment: samplePayload({ branding: bad }) });
    assert.equal(res.status, 400, route);
    assert.match(res.body.message, /PNG or JPEG/);
  }

  const save = await request(app).post("/api/assessments/save").set(auth(token)).send({ assessment: samplePayload({ branding: bad }) });
  assert.equal(save.status, 400);

  const manual = await request(app)
    .post("/api/assessments/build-manual")
    .send({ topic: "T", questions: samplePayload().questions, branding: bad });
  assert.equal(manual.status, 400);

  const sections = [{ type: "mcq", count: 2, marksPerQuestion: 1 }];
  for (const route of ["generate", "generate/stream"]) {
    const res = await request(app).post(`/api/assessments/${route}`).send({ topic: "T", category: "technical", sections, branding: bad });
    assert.equal(res.status, 400, route);
    assert.match(res.body.message, /PNG or JPEG/);
  }
});

test("a valid logo passes the generate checks (and only fails later for lack of AI keys)", async () => {
  const sections = [{ type: "mcq", count: 2, marksPerQuestion: 1 }];
  const res = await request(app)
    .post("/api/assessments/generate")
    .send({ topic: "T", category: "technical", sections, branding: { logo: logoDataUrl() } });
  assert.notEqual(res.status, 400);
});

test("build-manual keeps a valid logo in the preview", async () => {
  const res = await request(app)
    .post("/api/assessments/build-manual")
    .send({ topic: "T", questions: samplePayload().questions, branding: { instituteName: "Inst", logo: logoDataUrl() } });
  assert.equal(res.status, 200);
  assert.equal(res.body.assessment.branding.instituteName, "Inst");
  assert.ok(res.body.assessment.branding.logo.startsWith("data:image/png"));
});

// ---------- saved assessments ----------
test("saving keeps the logo: stored PDF has it, history list omits the bytes, detail keeps them", async () => {
  const { token } = makeUser();
  const save = await request(app).post("/api/assessments/save").set(auth(token)).send({ assessment: withLogo() });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  const id = save.body.assessmentId;

  const storedPdf = fs.readFileSync(path.join(process.env.UPLOAD_DIR, id, "pdf.pdf"));
  assert.ok(storedPdf.includes("/Subtype /Image"), "stored PDF should include the logo");

  const history = await request(app).get("/api/assessments/history").set(auth(token));
  const row = history.body.assessments.find((a) => a._id === id);
  assert.equal(row.branding.hasLogo, true);
  assert.equal(JSON.stringify(history.body).includes("data:image"), false);

  const detail = await request(app).get(`/api/assessments/${id}`).set(auth(token));
  assert.ok(detail.body.assessment.branding.logo.startsWith("data:image/png;base64,"));
});

test("an old saved assessment with a broken logo still exports, just without it", async () => {
  // simulate bad data that predates validation
  const { Assessments } = require("../models");
  const { token, user } = makeUser();
  const save = await request(app).post("/api/assessments/save").set(auth(token)).send({ assessment: withLogo() });
  Assessments.update(save.body.assessmentId, { branding: { instituteName: "Old", logo: "data:image/png;base64,AAAA" } });
  // drop the copy stored at save time so the download has to rebuild from the broken data
  await require("../services/assessmentFiles").invalidate(save.body.assessmentId);
  assert.ok(user);

  const res = await request(app)
    .get(`/api/assessments/${save.body.assessmentId}/files/docx`)
    .set(auth(token))
    .buffer(true)
    .parse(binary);
  assert.equal(res.status, 200);
  assert.equal(res.body.includes("word/media/"), false);
});
