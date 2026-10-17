/**
 * storageService.js
 * Keeps the generated PDF/DOCX of a saved assessment.
 *
 * Two providers, picked automatically from the environment:
 *  - Cloudinary, when CLOUDINARY_URL (or CLOUDINARY_CLOUD_NAME +
 *    CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET) is set. Files go up as "raw"
 *    resources through Cloudinary's signed upload API (no SDK needed).
 *  - Local disk otherwise (UPLOAD_DIR, default server/data-store/files), so
 *    the app works out of the box with nothing to sign up for.
 *
 * Callers never see provider details: they store the small `meta` object
 * returned by putFile on the assessment and hand it back to getFile/removeFile.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { nanoid } = require("nanoid");
const { DATA_DIR } = require("../data/paths");

const FORMATS = {
  pdf: { ext: "pdf", mime: "application/pdf" },
  docx: {
    ext: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
};

function uploadDir() {
  return process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(DATA_DIR, "files");
}

function cloudinaryConfig() {
  const url = process.env.CLOUDINARY_URL;
  if (url) {
    const m = /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/.exec(url.trim());
    if (m) return { apiKey: m[1], apiSecret: m[2], cloudName: m[3] };
  }
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
    return { cloudName: CLOUDINARY_CLOUD_NAME, apiKey: CLOUDINARY_API_KEY, apiSecret: CLOUDINARY_API_SECRET };
  }
  return null;
}

function providerName() {
  return cloudinaryConfig() ? "cloudinary" : "local";
}

function assertSafe(assessmentId, format) {
  if (!/^[A-Za-z0-9_-]+$/.test(String(assessmentId))) throw new Error("Invalid assessment id for storage.");
  if (!FORMATS[format]) throw new Error(`Unsupported file format "${format}".`);
}

// Cloudinary signs the alphabetically sorted "key=value&..." string plus the
// API secret with SHA-1. Exported so tests can check it against the spec.
function cloudinarySignature(params, apiSecret) {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return crypto.createHash("sha1").update(toSign + apiSecret).digest("hex");
}

async function cloudinaryPost(cfg, action, fields, file) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signed = { ...fields, timestamp };
  const form = new FormData();
  Object.entries(signed).forEach(([k, v]) => form.append(k, String(v)));
  form.append("api_key", cfg.apiKey);
  form.append("signature", cloudinarySignature(signed, cfg.apiSecret));
  if (file) form.append("file", new Blob([file.buffer], { type: file.mime }), file.name);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/raw/${action}`, {
    method: "POST",
    body: form,
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON error page - handled below
  }
  if (!res.ok) {
    const reason = (body && body.error && body.error.message) || `HTTP ${res.status}`;
    throw new Error(`Cloudinary ${action} failed: ${reason}`);
  }
  return body;
}

// Stores `buffer` and returns the meta to keep on the assessment.
async function putFile(assessmentId, format, buffer) {
  assertSafe(assessmentId, format);
  const { ext, mime } = FORMATS[format];
  const cfg = cloudinaryConfig();

  if (cfg) {
    // The random part makes the public id unguessable; the extension keeps
    // the resource's URL ending in .pdf/.docx.
    const publicId = `aas/${assessmentId}/${format}-${nanoid(16)}.${ext}`;
    const body = await cloudinaryPost(cfg, "upload", { public_id: publicId }, {
      buffer,
      mime,
      name: `${format}.${ext}`,
    });
    return {
      provider: "cloudinary",
      key: body.public_id || publicId,
      url: body.secure_url,
      size: buffer.length,
      storedAt: new Date().toISOString(),
    };
  }

  const key = `${assessmentId}/${format}.${ext}`;
  const full = path.join(uploadDir(), key);
  await fs.promises.mkdir(path.dirname(full), { recursive: true });
  await fs.promises.writeFile(full, buffer);
  return { provider: "local", key, size: buffer.length, storedAt: new Date().toISOString() };
}

// Returns a Buffer, or null if the file is gone (so the caller can rebuild it).
async function getFile(meta) {
  if (!meta || !meta.key) return null;
  if (meta.provider === "cloudinary") {
    if (!meta.url) return null;
    const res = await fetch(meta.url);
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }
  const full = path.join(uploadDir(), meta.key);
  // Defence in depth: never read outside the upload folder.
  if (!path.resolve(full).startsWith(uploadDir() + path.sep)) return null;
  try {
    return await fs.promises.readFile(full);
  } catch {
    return null;
  }
}

async function removeFile(meta) {
  if (!meta || !meta.key) return;
  try {
    if (meta.provider === "cloudinary") {
      const cfg = cloudinaryConfig();
      if (cfg) await cloudinaryPost(cfg, "destroy", { public_id: meta.key });
      return;
    }
    const full = path.join(uploadDir(), meta.key);
    if (path.resolve(full).startsWith(uploadDir() + path.sep)) await fs.promises.rm(full, { force: true });
  } catch (err) {
    // A leftover file is harmless; never block deleting the assessment on it.
    console.warn(`Could not remove stored file ${meta.key}: ${err.message}`);
  }
}

async function removeAssessmentFiles(files) {
  if (!files) return;
  await Promise.all(Object.keys(FORMATS).map((f) => removeFile(files[f])));
  const first = files.pdf || files.docx;
  if (first && first.provider === "local") {
    const dir = path.join(uploadDir(), first.key.split("/")[0]);
    if (path.resolve(dir).startsWith(uploadDir() + path.sep)) await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

module.exports = {
  FORMATS,
  providerName,
  putFile,
  getFile,
  removeFile,
  removeAssessmentFiles,
  cloudinarySignature,
};
