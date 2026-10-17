/**
 * assessmentFiles.js
 * Renders a SAVED assessment to PDF/DOCX, stores the result through
 * storageService, and records it on the assessment's `files` field.
 *
 * `files` holds internal storage details per format ({provider, key, size...})
 * plus `pdfUrl` / `docxUrl`, which are the app's own authenticated download
 * paths - never a raw storage link. Use publicAssessment() before sending an
 * assessment to a client so the internals stay on the server.
 */
const { Assessments, Questions } = require("../models");
const { buildAssessmentPDF } = require("./pdfService");
const { buildAssessmentDOCX } = require("./docxService");
const storage = require("./storageService");

function downloadPath(assessmentId, format) {
  return `/api/assessments/${assessmentId}/files/${format}`;
}

// The saved assessment as the export services expect it: questions attached
// in order, questions an admin removed left out, totals recomputed to match.
function toExportPayload(assessment) {
  const questions = (assessment.questions || [])
    .map((id) => Questions.findById(id))
    .filter((q) => q && !(q.moderation && q.moderation.status === "removed"));
  const totalMarks = questions.reduce((sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1), 0);
  return {
    ...assessment,
    questions,
    totalQuestions: questions.length,
    totalMarks: Math.round(totalMarks * 100) / 100,
  };
}

function renderPdfBuffer(payload) {
  return new Promise((resolve, reject) => {
    const doc = buildAssessmentPDF(payload, { includeAnswerKey: payload.includeAnswerKey });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

function renderDocxBuffer(payload) {
  return buildAssessmentDOCX(payload, { includeAnswerKey: payload.includeAnswerKey });
}

async function render(format, payload) {
  return format === "pdf" ? renderPdfBuffer(payload) : renderDocxBuffer(payload);
}

// Builds and stores one format, then updates the assessment record.
async function buildAndStore(assessmentId, format) {
  const assessment = Assessments.findById(assessmentId);
  if (!assessment) throw new Error("Assessment not found.");
  const buffer = await render(format, toExportPayload(assessment));
  const meta = await storage.putFile(assessmentId, format, buffer);

  // Re-read: another request may have updated `files` while we rendered.
  const latest = Assessments.findById(assessmentId) || assessment;
  const files = {
    ...(latest.files || {}),
    [format]: meta,
    [`${format}Url`]: downloadPath(assessmentId, format),
  };
  Assessments.update(assessmentId, { files });
  return { meta, buffer };
}

// Called right after saving. Failure here must never fail the save itself:
// the questions are the source of truth and the file is rebuilt on demand.
async function generateAll(assessmentId) {
  const results = await Promise.allSettled(Object.keys(storage.FORMATS).map((f) => buildAndStore(assessmentId, f)));
  results.forEach((r, i) => {
    if (r.status === "rejected") {
      console.warn(`File storage failed for ${assessmentId} (${Object.keys(storage.FORMATS)[i]}): ${r.reason.message}`);
    }
  });
}

// Returns { buffer, rebuilt } for a download - the stored file if it is still
// there, otherwise a fresh one (which is stored again for next time).
async function getOrRebuild(assessment, format) {
  const stored = await storage.getFile((assessment.files || {})[format]);
  if (stored) return { buffer: stored, rebuilt: false };
  const { buffer } = await buildAndStore(assessment._id, format);
  return { buffer, rebuilt: true };
}

// Used when the saved questions change (admin edit/removal) - the stored
// copies are now out of date, so drop them; the next download rebuilds.
async function invalidate(assessmentId) {
  const assessment = Assessments.findById(assessmentId);
  if (!assessment || !assessment.files) return;
  await storage.removeAssessmentFiles(assessment.files);
  Assessments.update(assessmentId, { files: null });
}

// What clients may see: availability and download paths, never storage keys.
function publicFiles(files) {
  if (!files) return null;
  const out = {};
  for (const f of Object.keys(storage.FORMATS)) {
    if (files[f]) {
      out[`${f}Url`] = files[`${f}Url`] || null;
      out[`${f}Size`] = files[f].size || 0;
    }
  }
  return Object.keys(out).length ? out : null;
}

function publicAssessment(assessment) {
  return { ...assessment, files: publicFiles(assessment.files) };
}

module.exports = {
  generateAll,
  getOrRebuild,
  invalidate,
  publicFiles,
  publicAssessment,
  toExportPayload,
  renderPdfBuffer,
  renderDocxBuffer,
};
