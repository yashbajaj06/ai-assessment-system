/**
 * marksheetService.js
 * One-page-or-two PDF with a student's result: the institute logo and name,
 * who took it, the score and percentage, and (when allowed) a row per question.
 * Black and grey only, so it prints cleanly on any printer.
 *
 * It never contains the questions' text or the correct answers - only marks -
 * so it is safe to hand to a student even when the review is switched off.
 */
const PDFDocument = require("pdfkit");
const { logoFrom, fitBox } = require("../utils/branding");

const MARGIN = 56;
const LEFT = MARGIN;
const RIGHT = 595 - MARGIN;
const WIDTH = RIGHT - LEFT;
const LOGO_W = 160;
const LOGO_H = 56;
const ROW_H = 22;

const STATUS_LABEL = {
  correct: "Correct",
  wrong: "Wrong",
  unanswered: "Not answered",
  pending: "Awaiting marks",
  graded: "Marked",
};

function fmt(n) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return String(v);
}

function fmtDuration(sec) {
  if (!Number.isFinite(sec)) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m} min ${s} s` : `${s} s`;
}

function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC";
}

function ensureSpace(doc, needed) {
  if (doc.y + needed > doc.page.height - 70) {
    doc.addPage();
    doc.x = LEFT;
  }
}

function header(doc, assessment) {
  const branding = assessment.branding || {};
  const logo = logoFrom(branding);
  doc.x = LEFT;
  if (logo) {
    const { width, height } = fitBox(logo.width, logo.height, LOGO_W, LOGO_H);
    doc.image(logo.buffer, LEFT + (WIDTH - width) / 2, doc.y, { width, height });
    doc.y += height + 10;
    doc.x = LEFT;
  }
  if (branding.instituteName) {
    doc.font("Helvetica").fontSize(11).fillColor("#444").text(branding.instituteName, LEFT, doc.y, { width: WIDTH, align: "center" });
    doc.moveDown(0.4);
  }
  doc.font("Helvetica-Bold").fontSize(22).fillColor("#111").text("Marksheet", LEFT, doc.y, { width: WIDTH, align: "center" });
  doc.moveDown(0.2);
  doc
    .font("Helvetica")
    .fontSize(12)
    .fillColor("#444")
    .text(branding.examTitle || assessment.topic, LEFT, doc.y, { width: WIDTH, align: "center" });
  doc.moveDown(0.8);
  doc.moveTo(LEFT, doc.y).lineTo(RIGHT, doc.y).lineWidth(0.8).strokeColor("#bbb").stroke();
  doc.y += 16;
  doc.x = LEFT;
}

function infoBlock(doc, assessment, attempt) {
  const rows = [
    ["Student", attempt.respondentName || "Anonymous"],
    attempt.respondentEmail ? ["Email", attempt.respondentEmail] : null,
    ["Assessment", assessment.topic],
    ["Submitted", fmtDate(attempt.submittedAt)],
    Number.isFinite(attempt.durationSeconds) ? ["Time taken", fmtDuration(attempt.durationSeconds)] : null,
  ].filter(Boolean);

  for (const [label, value] of rows) {
    const y = doc.y;
    doc.font("Helvetica").fontSize(10.5).fillColor("#777").text(label, LEFT, y, { width: 100 });
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#111").text(String(value), LEFT + 110, y, { width: WIDTH - 110 });
    doc.y = Math.max(doc.y, y + 16);
  }
  doc.y += 10;
}

function scoreBox(doc, summary) {
  const y = doc.y;
  const h = 78;
  doc.roundedRect(LEFT, y, WIDTH, h, 6).lineWidth(1.2).strokeColor("#222").stroke();

  doc.font("Helvetica").fontSize(10).fillColor("#777").text("SCORE", LEFT + 22, y + 14, { width: 200 });
  doc.font("Helvetica-Bold").fontSize(30).fillColor("#111").text(`${fmt(summary.score)} / ${fmt(summary.totalMarks)}`, LEFT + 22, y + 28, { width: 260, lineBreak: false });

  doc.font("Helvetica").fontSize(10).fillColor("#777").text("PERCENTAGE", LEFT + 320, y + 14, { width: 160 });
  doc.font("Helvetica-Bold").fontSize(30).fillColor("#111").text(`${fmt(summary.percentage)}%`, LEFT + 320, y + 28, { width: 160, lineBreak: false });

  doc.y = y + h + 12;
  doc.x = LEFT;

  if (summary.pendingCount > 0) {
    doc
      .font("Helvetica-Oblique")
      .fontSize(10)
      .fillColor("#444")
      .text(
        `${summary.pendingCount} written question${summary.pendingCount === 1 ? " is" : "s are"} still waiting to be marked (${fmt(summary.pendingMarks)} marks). This score will change once they are marked.`,
        LEFT,
        doc.y,
        { width: WIDTH }
      );
    doc.moveDown(0.8);
  }
}

function questionTable(doc, perQuestion) {
  ensureSpace(doc, 70);
  doc.font("Helvetica-Bold").fontSize(12).fillColor("#111").text("Question-wise marks", LEFT, doc.y, { width: WIDTH });
  doc.y += 8;

  const cols = { no: LEFT + 6, type: LEFT + 50, status: LEFT + 190, got: LEFT + 360, of: LEFT + 430 };
  const head = () => {
    const y = doc.y;
    doc.rect(LEFT, y, WIDTH, ROW_H).fillColor("#eeeeee").fill();
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#333");
    doc.text("No.", cols.no, y + 6, { width: 40, lineBreak: false });
    doc.text("Type", cols.type, y + 6, { width: 130, lineBreak: false });
    doc.text("Result", cols.status, y + 6, { width: 160, lineBreak: false });
    doc.text("Marks got", cols.got, y + 6, { width: 60, lineBreak: false });
    doc.text("Out of", cols.of, y + 6, { width: 60, lineBreak: false });
    doc.y = y + ROW_H;
  };
  head();

  perQuestion.forEach((q, i) => {
    if (doc.y + ROW_H > doc.page.height - 70) {
      doc.addPage();
      head();
    }
    const y = doc.y;
    const status = !q.answered ? "unanswered" : q.auto ? (q.correct ? "correct" : "wrong") : q.awarded === null ? "pending" : "graded";
    doc.font("Helvetica").fontSize(10).fillColor("#222");
    doc.text(String(i + 1), cols.no, y + 6, { width: 40, lineBreak: false });
    doc.text(String(q.type || "").replace(/-/g, " "), cols.type, y + 6, { width: 130, lineBreak: false });
    doc.text(STATUS_LABEL[status], cols.status, y + 6, { width: 160, lineBreak: false });
    doc.text(q.awarded === null || q.awarded === undefined ? "-" : fmt(q.awarded), cols.got, y + 6, { width: 60, lineBreak: false });
    doc.text(fmt(q.marks), cols.of, y + 6, { width: 60, lineBreak: false });
    doc.moveTo(LEFT, y + ROW_H).lineTo(RIGHT, y + ROW_H).lineWidth(0.4).strokeColor("#dddddd").stroke();
    doc.y = y + ROW_H;
  });
  doc.x = LEFT;
}

function footers(doc) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#999")
      .text(`Computer-generated marksheet  |  Page ${i + 1} of ${range.count}`, LEFT, doc.page.height - 36, {
        width: WIDTH,
        align: "center",
        lineBreak: false,
      });
    doc.page.margins.bottom = bottom;
  }
}

/**
 * @param {object} p
 * @param {object} p.assessment  the saved paper (topic, branding)
 * @param {object} p.attempt     the stored attempt (name, email, submittedAt, durationSeconds)
 * @param {object} p.summary     scoring.summarize() result
 * @param {object[]} p.perQuestion  marking snapshot
 * @param {boolean} [p.detail=true] include the question-wise table
 * @returns {Promise<Buffer>}
 */
function buildMarksheetPDF({ assessment, attempt, summary, perQuestion, detail = true }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      margins: { top: MARGIN, bottom: 70, left: MARGIN, right: MARGIN },
      size: "A4",
      bufferPages: true,
      info: { Title: `Marksheet - ${assessment.topic}`, Author: (assessment.branding && assessment.branding.instituteName) || "AI Assessment System" },
    });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      header(doc, assessment);
      infoBlock(doc, assessment, attempt);
      scoreBox(doc, summary);
      if (detail && Array.isArray(perQuestion) && perQuestion.length) questionTable(doc, perQuestion);
      footers(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function marksheetFilename(attempt) {
  const base = String(attempt.respondentName || "student").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "student";
  return `marksheet-${base}.pdf`;
}

module.exports = { buildMarksheetPDF, marksheetFilename };
