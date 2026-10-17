const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  TabStopType,
  ImageRun,
} = require("docx");
const { logoFrom, fitBox } = require("../utils/branding");

// Logo box in the header, in pixels (docx sizes images in px at 96 dpi).
const LOGO_MAX_WIDTH = 240;
const LOGO_MAX_HEIGHT = 85;

// Default docx page is Letter (12240 twips wide) with 1440-twip (1")
// margins on each side, so the usable width is 12240 - 1440*2 = 9360 twips.
const RIGHT_TAB_POSITION = 9360;

function marksLabelFor(q) {
  const marks = q.marks || 1;
  return `[${marks} mark${marks !== 1 ? "s" : ""}]`;
}

/**
 * Builds a .docx Buffer matching the same layout as the PDF export, so
 * output looks consistent regardless of which format the user picks.
 *
 * Marks are right-aligned via a tab stop at the page's right margin, on the
 * same line as the question, rather than prefixed in front of the question
 * text. Difficulty is never shown on the paper - only used internally.
 */
async function buildAssessmentDOCX(assessment, { includeAnswerKey = true, versionLabel = null } = {}) {
  const { branding } = assessment;
  const children = [];

  const logo = logoFrom(branding);
  if (logo) {
    const { width, height } = fitBox(logo.width, logo.height, LOGO_MAX_WIDTH, LOGO_MAX_HEIGHT);
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 120 },
        children: [new ImageRun({ data: logo.buffer, type: logo.type, transformation: { width, height } })],
      })
    );
  }

  if (branding && branding.instituteName) {
    children.push(
      new Paragraph({
        text: branding.instituteName,
        alignment: AlignmentType.CENTER,
      })
    );
  }

  children.push(
    new Paragraph({
      text: (branding && branding.examTitle) || assessment.topic,
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.CENTER,
    })
  );

  if (versionLabel) {
    children.push(new Paragraph({ text: versionLabel, alignment: AlignmentType.CENTER }));
  }

  const metaBits = [
    `Topic: ${assessment.topic}`,
    `Category: ${assessment.category}`,
    `Total Questions: ${assessment.totalQuestions}`,
  ];
  if (assessment.totalDurationMinutes) metaBits.push(`Duration: ${assessment.totalDurationMinutes} min`);
  if (assessment.totalMarks) metaBits.push(`Total Marks: ${assessment.totalMarks}`);
  if (assessment.negativeMarking && assessment.negativeMarking.enabled) {
    metaBits.push(`Negative marking: -${assessment.negativeMarking.value}`);
  }

  children.push(
    new Paragraph({ text: metaBits.join("   |   "), alignment: AlignmentType.CENTER }),
    new Paragraph({ text: "" })
  );

  let currentSection = null;
  assessment.questions.forEach((q, idx) => {
    if (q.section && q.section !== currentSection) {
      currentSection = q.section;
      children.push(
        new Paragraph({
          children: [new TextRun({ text: currentSection, bold: true, underline: {}, color: "4450e0" })],
          spacing: { before: 200, after: 100 },
        })
      );
    }

    children.push(
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: RIGHT_TAB_POSITION }],
        children: [
          new TextRun({ text: `${idx + 1}. ${q.text}`, bold: true }),
          new TextRun({ text: `\t${marksLabelFor(q)}`, italics: true, color: "666666", size: 18 }),
        ],
      })
    );
    if ((q.type === "mcq" || q.type === "msq") && q.options && q.options.length) {
      q.options.forEach((opt, i) => {
        children.push(new Paragraph({ text: `   ${String.fromCharCode(65 + i)}. ${opt}` }));
      });
    } else {
      children.push(new Paragraph({ text: "   ______________________________________________" }));
    }
    children.push(new Paragraph({ text: "" }));
  });

  if (includeAnswerKey) {
    children.push(
      new Paragraph({
        text: "Answer Key",
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        pageBreakBefore: true,
      })
    );
    assessment.questions.forEach((q, idx) => {
      children.push(
        new Paragraph({ text: `${idx + 1}. ${q.correctAnswer || "(instructor to grade)"}` })
      );
      if (q.explanation) {
        children.push(new Paragraph({ text: `    Explanation: ${q.explanation}` }));
      }
    });
  }

  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

module.exports = { buildAssessmentDOCX };
