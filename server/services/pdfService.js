const PDFDocument = require("pdfkit");
const { logoFrom, fitBox } = require("../utils/branding");

// Logo box on the page header, in points.
const LOGO_MAX_WIDTH = 180;
const LOGO_MAX_HEIGHT = 64;

// ---------- Layout ----------
// Roomy on purpose: generous margins, larger type and clear gaps so the paper
// is comfortable to read and to write on when printed.
const MARGIN = 60;
const PAGE_LEFT = MARGIN;
const PAGE_RIGHT = 595 - MARGIN; // A4 width is 595pt
const FULL_WIDTH = PAGE_RIGHT - PAGE_LEFT;

const OPTION_INDENT = 18; // where the option letter starts
const OPTION_TEXT_INDENT = 40; // where the option text starts (hanging indent)

const SIZE = {
  title: 22,
  meta: 10.5,
  section: 14,
  question: 12,
  option: 11,
  marks: 10,
  code: 9.5,
};

const GAP = {
  afterHeader: 22,
  beforeSection: 14,
  afterSection: 12,
  questionToOptions: 8,
  betweenOptions: 5,
  betweenQuestions: 26,
};

// How many ruled lines to leave for a written answer, by question type.
const ANSWER_LINES = { short: 4, "error-finding": 5, coding: 8 };
const DEFAULT_ANSWER_LINES = 4;
const LINE_HEIGHT = 26;

function marksLabelFor(q) {
  const marks = q.marks || 1;
  return `[${marks} mark${marks !== 1 ? "s" : ""}]`;
}

const usableBottom = (doc) => doc.page.height - doc.page.margins.bottom;
const usableHeight = (doc) => usableBottom(doc) - doc.page.margins.top;

// Starts a new page if `needed` points don't fit below the cursor - unless the
// block is taller than a whole page, in which case it has to flow anyway.
function ensureSpace(doc, needed) {
  if (needed > usableHeight(doc)) return;
  if (doc.y + needed > usableBottom(doc)) doc.addPage();
}

function normalize(s) {
  return String(s).trim().toLowerCase().replace(/[.\s]+$/, "");
}

// For choice questions, shows the letter(s) together with the text, e.g.
// "B.  Training a model with labeled data..." so the key is quick to check
// against the paper. Falls back to the raw answer if nothing matches.
function answerLines(q) {
  const raw = q.correctAnswer;
  if (!raw) return "(instructor to grade)";
  const opts = q.options || [];
  if (!opts.length || (q.type !== "mcq" && q.type !== "msq")) return String(raw);

  const answer = normalize(raw);
  let matched = [];
  if (q.type === "mcq") {
    const exact = opts.findIndex((o) => normalize(o) === answer);
    if (exact !== -1) matched = [exact];
  }
  if (!matched.length) {
    matched = opts.map((o, i) => (answer.includes(normalize(o)) ? i : -1)).filter((i) => i !== -1);
  }
  if (!matched.length) return String(raw);
  return matched.map((i) => `${String.fromCharCode(65 + i)}.  ${opts[i]}`).join("\n");
}

function drawHeader(doc, assessment, versionLabel) {
  const { branding } = assessment;
  doc.x = PAGE_LEFT;

  // Optional logo, centred above the institute name.
  const logo = logoFrom(branding);
  if (logo) {
    const { width, height } = fitBox(logo.width, logo.height, LOGO_MAX_WIDTH, LOGO_MAX_HEIGHT);
    doc.image(logo.buffer, PAGE_LEFT + (FULL_WIDTH - width) / 2, doc.y, { width, height });
    // image() with an explicit position doesn't move the cursor - do it here.
    doc.y += height + 12;
    doc.x = PAGE_LEFT;
  }

  if (branding && branding.instituteName) {
    doc.font("Helvetica").fontSize(11).fillColor("#555").text(branding.instituteName, PAGE_LEFT, doc.y, {
      width: FULL_WIDTH,
      align: "center",
    });
    doc.moveDown(0.4);
  }

  doc
    .font("Helvetica-Bold")
    .fontSize(SIZE.title)
    .fillColor("#111")
    .text(branding && branding.examTitle ? branding.examTitle : assessment.topic, PAGE_LEFT, doc.y, {
      width: FULL_WIDTH,
      align: "center",
    });

  if (versionLabel) {
    doc.moveDown(0.3);
    doc.font("Helvetica").fontSize(11).fillColor("#888").text(versionLabel, PAGE_LEFT, doc.y, {
      width: FULL_WIDTH,
      align: "center",
    });
  }
  doc.moveDown(0.6);

  // Two short lines instead of one long line of "|" separators.
  const line1 = [`Topic: ${assessment.topic}`, `Category: ${assessment.category}`].join("      ");
  const line2 = [
    `Total Questions: ${assessment.totalQuestions}`,
    assessment.totalDurationMinutes ? `Duration: ${assessment.totalDurationMinutes} min` : null,
    assessment.totalMarks ? `Total Marks: ${assessment.totalMarks}` : null,
    assessment.negativeMarking && assessment.negativeMarking.enabled
      ? `Negative marking: -${assessment.negativeMarking.value}`
      : null,
  ]
    .filter(Boolean)
    .join("      ");

  doc.font("Helvetica").fontSize(SIZE.meta).fillColor("#444");
  doc.text(line1, PAGE_LEFT, doc.y, { width: FULL_WIDTH, align: "center", lineGap: 4 });
  doc.text(line2, PAGE_LEFT, doc.y, { width: FULL_WIDTH, align: "center", lineGap: 4 });

  doc.y += 14;
  doc.moveTo(PAGE_LEFT, doc.y).lineTo(PAGE_RIGHT, doc.y).lineWidth(0.8).strokeColor("#cfcfcf").stroke();
  doc.y += GAP.afterHeader;
  doc.x = PAGE_LEFT;
}

// Height a question block will take, and the numbers needed to draw it.
// Measured before drawing so a question never splits across two pages.
function measureQuestion(doc, q, number) {
  const marksLabel = marksLabelFor(q);
  doc.font("Helvetica").fontSize(SIZE.marks);
  const marksWidth = doc.widthOfString(marksLabel) + 8;
  const questionWidth = FULL_WIDTH - marksWidth - 8;
  const questionText = `${number}. ${q.text}`;
  const hasOptions = (q.type === "mcq" || q.type === "msq") && q.options && q.options.length;

  doc.font("Helvetica").fontSize(SIZE.question);
  const questionHeight = doc.heightOfString(questionText, { width: questionWidth, lineGap: 3 });

  let bodyHeight = 0;
  if (hasOptions) {
    doc.fontSize(SIZE.option);
    bodyHeight += GAP.questionToOptions;
    q.options.forEach((opt) => {
      bodyHeight +=
        doc.heightOfString(String(opt), { width: FULL_WIDTH - OPTION_TEXT_INDENT, lineGap: 2 }) + GAP.betweenOptions;
    });
  } else {
    const lines = ANSWER_LINES[q.type] || DEFAULT_ANSWER_LINES;
    bodyHeight += 6 + lines * LINE_HEIGHT;
  }
  return {
    marksLabel,
    marksWidth,
    questionWidth,
    questionText,
    hasOptions,
    totalHeight: questionHeight + bodyHeight,
  };
}

function drawSectionHeading(doc, label, firstQuestionHeight) {
  doc.font("Helvetica-Bold").fontSize(SIZE.section);
  const h = doc.heightOfString(label, { width: FULL_WIDTH });
  const headingHeight = GAP.beforeSection + h + 4 + GAP.afterSection;
  // Keep the heading on the same page as its first question - a heading
  // alone at the bottom of a page looks like a mistake.
  ensureSpace(doc, headingHeight + firstQuestionHeight);
  doc.y += GAP.beforeSection;
  doc.font("Helvetica-Bold").fontSize(SIZE.section).fillColor("#2f3bb8").text(label, PAGE_LEFT, doc.y, { width: FULL_WIDTH });
  doc.y += 4;
  doc.moveTo(PAGE_LEFT, doc.y).lineTo(PAGE_RIGHT, doc.y).lineWidth(0.6).strokeColor("#b9bdf0").stroke();
  doc.y += GAP.afterSection;
  doc.x = PAGE_LEFT;
}

function drawQuestion(doc, q, number, measured) {
  const { marksLabel, marksWidth, questionWidth, questionText, hasOptions, totalHeight } =
    measured || measureQuestion(doc, q, number);

  ensureSpace(doc, totalHeight);

  // ----- draw -----
  const startY = doc.y;
  doc
    .font("Helvetica")
    .fontSize(SIZE.marks)
    .fillColor("#666")
    .text(marksLabel, PAGE_RIGHT - marksWidth, startY + 1.5, { width: marksWidth, align: "right", lineBreak: false });

  doc
    .font("Helvetica")
    .fontSize(SIZE.question)
    .fillColor("#111")
    .text(questionText, PAGE_LEFT, startY, { width: questionWidth, lineGap: 3 });

  if (hasOptions) {
    doc.y += GAP.questionToOptions;
    q.options.forEach((opt, i) => {
      doc.font("Helvetica").fontSize(SIZE.option).fillColor("#333");
      const y = doc.y;
      doc.text(`${String.fromCharCode(65 + i)}.`, PAGE_LEFT + OPTION_INDENT, y, { lineBreak: false });
      doc.text(String(opt), PAGE_LEFT + OPTION_TEXT_INDENT, y, {
        width: FULL_WIDTH - OPTION_TEXT_INDENT,
        lineGap: 2,
      });
      doc.y += GAP.betweenOptions;
    });
  } else {
    const lines = ANSWER_LINES[q.type] || DEFAULT_ANSWER_LINES;
    let y = doc.y + 6;
    for (let i = 0; i < lines; i++) {
      y += LINE_HEIGHT;
      doc.moveTo(PAGE_LEFT + OPTION_INDENT, y).lineTo(PAGE_RIGHT, y).lineWidth(0.5).strokeColor("#c4c4c4").stroke();
    }
    doc.y = y;
  }

  doc.x = PAGE_LEFT;
  doc.y += GAP.betweenQuestions;
}

function drawAnswerKey(doc, assessment) {
  doc.addPage();
  doc.font("Helvetica-Bold").fontSize(18).fillColor("#111").text("Answer Key", PAGE_LEFT, doc.y, {
    width: FULL_WIDTH,
    align: "center",
  });
  doc.y += 10;
  doc.moveTo(PAGE_LEFT, doc.y).lineTo(PAGE_RIGHT, doc.y).lineWidth(0.8).strokeColor("#cfcfcf").stroke();
  doc.y += 20;

  const NUMBER_WIDTH = 30;
  const BODY_X = PAGE_LEFT + NUMBER_WIDTH;
  const BODY_WIDTH = FULL_WIDTH - NUMBER_WIDTH;

  assessment.questions.forEach((q, idx) => {
    const answer = answerLines(q);
    const isCode = q.type === "coding" && /\n/.test(answer);
    const explanation = q.explanation ? `Explanation: ${q.explanation}` : null;

    // measure
    const PAD = 8;
    let answerHeight;
    if (isCode) {
      doc.font("Courier").fontSize(SIZE.code);
      answerHeight = doc.heightOfString(answer, { width: BODY_WIDTH - PAD * 2, lineGap: 1.5 }) + PAD * 2;
    } else {
      doc.font("Helvetica-Bold").fontSize(11);
      answerHeight = doc.heightOfString(answer, { width: BODY_WIDTH, lineGap: 3 });
    }
    let explHeight = 0;
    if (explanation) {
      doc.font("Helvetica").fontSize(10);
      explHeight = 6 + doc.heightOfString(explanation, { width: BODY_WIDTH, lineGap: 3 });
    }
    ensureSpace(doc, answerHeight + explHeight);

    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#111").text(`${idx + 1}.`, PAGE_LEFT, y, { lineBreak: false });

    if (isCode) {
      const fits = answerHeight <= usableHeight(doc);
      if (fits) doc.rect(BODY_X, y - 2, BODY_WIDTH, answerHeight).fill("#f3f4f6");
      doc
        .font("Courier")
        .fontSize(SIZE.code)
        .fillColor("#222")
        .text(answer, BODY_X + (fits ? PAD : 0), y - 2 + (fits ? PAD : 0), {
          width: BODY_WIDTH - (fits ? PAD * 2 : 0),
          lineGap: 1.5,
        });
      doc.y = Math.max(doc.y, y - 2 + answerHeight);
    } else {
      doc.font("Helvetica-Bold").fontSize(11).fillColor("#111").text(answer, BODY_X, y, { width: BODY_WIDTH, lineGap: 3 });
    }

    if (explanation) {
      doc.y += 6;
      doc.font("Helvetica").fontSize(10).fillColor("#555").text(explanation, BODY_X, doc.y, {
        width: BODY_WIDTH,
        lineGap: 3,
      });
    }

    doc.x = PAGE_LEFT;
    doc.y += 18;
  });
}

// "Page X of Y" at the bottom of every page. Done last, once the total is known.
function drawPageNumbers(doc) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // otherwise writing this low triggers a blank extra page
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#999")
      .text(`Page ${i + 1} of ${range.count}`, PAGE_LEFT, doc.page.height - 38, {
        width: FULL_WIDTH,
        align: "center",
        lineBreak: false,
      });
    doc.page.margins.bottom = bottom;
  }
}

/**
 * Streams a generated PDF directly to the given response/writable stream.
 * Used both for guest downloads (streamed straight back, nothing kept on
 * server) and for logged-in users before the buffer is uploaded to storage.
 *
 * Marks are printed at the right margin, level with the start of the
 * question, rather than as a prefix in front of the question text - so
 * reading starts cleanly with the actual question. Difficulty is never
 * shown on the paper - it's only used internally to build the question set.
 */
function buildAssessmentPDF(assessment, { includeAnswerKey = true, versionLabel = null } = {}) {
  const doc = new PDFDocument({
    margins: { top: MARGIN, bottom: 70, left: MARGIN, right: MARGIN },
    size: "A4",
    bufferPages: true, // needed so page numbers can show the total page count
  });

  drawHeader(doc, assessment, versionLabel);

  let currentSection = null;
  assessment.questions.forEach((q, idx) => {
    const measured = measureQuestion(doc, q, idx + 1);
    if (q.section && q.section !== currentSection) {
      currentSection = q.section;
      // Only reserve room for the part of a very tall question that must stay with the heading.
      drawSectionHeading(doc, currentSection, Math.min(measured.totalHeight, usableHeight(doc) / 2));
    }
    drawQuestion(doc, q, idx + 1, measured);
  });

  if (includeAnswerKey) drawAnswerKey(doc, assessment);

  drawPageNumbers(doc);
  return doc; // caller pipes this to res or to a file/buffer, then calls end()
}

module.exports = { buildAssessmentPDF };
