const { test } = require("node:test");
const assert = require("node:assert/strict");
const { gradeAttempt, summarize, applyManualMarks, buildReview, statusOf } = require("../services/attemptScoring");

const mcq = (id, extra = {}) => ({ _id: id, type: "mcq", text: `Q ${id}`, options: ["A", "B", "C"], correctAnswer: "B", marks: 2, ...extra });
const msq = (id, extra = {}) => ({ _id: id, type: "msq", text: `Q ${id}`, options: ["A", "B", "C", "D"], correctAnswer: "A, C", marks: 3, ...extra });
const written = (id, type = "short", marks = 4) => ({ _id: id, type, text: `Q ${id}`, options: [], correctAnswer: "model answer", marks });
const ans = (questionId, answer) => ({ questionId, answer });
const NEG = { enabled: true, value: 1 };

function grade(questions, answers, negativeMarking, codeResults) {
  const per = gradeAttempt({ questions, answers, negativeMarking, codeResults });
  return { per, ...summarize(per) };
}

test("MCQ: right earns the question's marks, wrong earns nothing without negative marking", () => {
  const r = grade([mcq("a"), mcq("b")], [ans("a", "B"), ans("b", "C")]);
  assert.equal(r.score, 2);
  assert.equal(r.totalMarks, 4);
  assert.deepEqual(r.per.map((e) => e.correct), [true, false]);
});

test("negative marking: wrong answers lose points, blanks lose nothing", () => {
  const r = grade([mcq("a"), mcq("b"), mcq("c")], [ans("a", "B"), ans("b", "A")], NEG);
  // +2 (right), -1 (wrong), 0 (blank)
  assert.equal(r.score, 1);
  assert.equal(r.per[2].awarded, 0);
  assert.equal(r.per[2].answered, false);
});

test("the final score never goes below zero, but the raw figure is still reported", () => {
  const r = grade([mcq("a"), mcq("b"), mcq("c")], [ans("a", "A"), ans("b", "A"), ans("c", "A")], NEG);
  assert.equal(r.score, 0);
  assert.equal(r.rawScore, -3);
  assert.equal(r.percentage, 0);
});

test("bad negative-marking settings mean no penalty", () => {
  for (const nm of [undefined, null, { enabled: false, value: 5 }, { enabled: true, value: 0 }, { enabled: true, value: -2 }, { enabled: true, value: "abc" }]) {
    const r = grade([mcq("a")], [ans("a", "A")], nm);
    assert.equal(r.rawScore, 0, JSON.stringify(nm));
    assert.equal(Object.is(r.per[0].awarded, -0), false, "never a negative zero");
  }
});

test("fractional penalties are exact, not floating-point noise", () => {
  const qs = [mcq("a", { marks: 1 }), mcq("b", { marks: 1 }), mcq("c", { marks: 1 })];
  const r = grade(qs, [ans("a", "A"), ans("b", "A"), ans("c", "B")], { enabled: true, value: 0.1 });
  assert.equal(r.rawScore, 0.8); // 1 - 0.1 - 0.1
});

test("multiple-correct: only the exact set earns marks, in any order", () => {
  const q = [msq("m")];
  assert.equal(grade(q, [ans("m", "A, C")]).score, 3);
  assert.equal(grade(q, [ans("m", "C,A")]).score, 3);
  assert.equal(grade(q, [ans("m", " C ,  A ")]).score, 3);
  assert.equal(grade(q, [ans("m", "A")]).score, 0, "partial is wrong");
  assert.equal(grade(q, [ans("m", "A, B, C")]).score, 0, "an extra option is wrong");
  assert.equal(grade(q, [ans("m", "B, D")], NEG).rawScore, -1);
});

test("a multiple-correct question with nothing ticked counts as unanswered, not wrong", () => {
  for (const blank of ["", " ", ",", " , ,"]) {
    const r = grade([msq("m")], [ans("m", blank)], NEG);
    assert.equal(r.per[0].answered, false, JSON.stringify(blank));
    assert.equal(r.rawScore, 0);
  }
});

test("a question with no stored correct answer can't be answered correctly", () => {
  assert.equal(grade([mcq("a", { correctAnswer: "" })], [ans("a", "")]).score, 0);
  assert.equal(grade([msq("m", { correctAnswer: "" })], [ans("m", "A")]).score, 0);
});

test("written questions wait for a teacher; blank ones are just zero", () => {
  const r = grade([written("s"), written("c", "coding", 6), written("e", "error-finding", 3)], [ans("s", "my answer"), ans("e", "   ")]);
  assert.deepEqual(r.per.map((e) => e.awarded), [null, 0, 0]);
  assert.equal(r.pendingCount, 1);
  assert.equal(r.pendingMarks, 4);
  assert.equal(r.score, 0);
  assert.equal(r.totalMarks, 13);
});

test("invalid or missing marks count as 1; duplicate answers use the last one", () => {
  const r = grade([mcq("a", { marks: 0 }), mcq("b", { marks: "x" }), mcq("c", { marks: undefined })], [ans("a", "B"), ans("a", "A"), ans("b", "B")]);
  assert.equal(r.totalMarks, 3);
  assert.equal(r.per[0].correct, false, "the later answer for 'a' wins");
  assert.equal(r.score, 1);
});

test("answers for unknown questions and junk entries are ignored", () => {
  const r = grade([mcq("a")], [ans("zzz", "B"), null, { answer: "B" }, ans("a", "B")]);
  assert.equal(r.score, 2);
});

test("percentage is out of the whole paper, to one decimal", () => {
  const r = grade([mcq("a"), mcq("b"), mcq("c")], [ans("a", "B")]);
  assert.equal(r.percentage, 33.3);
  assert.equal(summarize([]).percentage, 0);
  assert.equal(summarize([]).totalMarks, 0);
});

// ---------- manual grading ----------
const base = () => gradeAttempt({ questions: [mcq("a"), written("s"), written("c", "coding", 6)], answers: [ans("a", "B"), ans("s", "text"), ans("c", "code")], negativeMarking: NEG });

test("grading fills in the pending marks and updates totals", () => {
  const out = applyManualMarks(base(), { s: 3, c: "4.5" });
  assert.ok(!out.error);
  const s = summarize(out.perQuestion);
  assert.equal(s.score, 2 + 3 + 4.5);
  assert.equal(s.pendingCount, 0);
  assert.equal(s.manualScore, 7.5);
});

test("grading doesn't touch the original snapshot", () => {
  const original = base();
  applyManualMarks(original, { s: 3 });
  assert.equal(original[1].awarded, null);
});

test("full marks, zero and a cleared grade are all allowed", () => {
  const out = applyManualMarks(base(), { s: 4, c: 0 });
  assert.deepEqual([out.perQuestion[1].awarded, out.perQuestion[2].awarded], [4, 0]);
  const cleared = applyManualMarks(out.perQuestion, { s: null });
  assert.equal(cleared.perQuestion[1].awarded, null);
  assert.equal(summarize(cleared.perQuestion).pendingCount, 1);
});

test("marks are rounded to two decimals", () => {
  assert.equal(applyManualMarks(base(), { s: 2.3333 }).perQuestion[1].awarded, 2.33);
});

test("grading rejects anything that isn't a sensible mark for a written answer", () => {
  const cases = [
    [{ s: 5 }, /between 0 and 4/],
    [{ s: -1 }, /between 0 and 4/],
    [{ s: "abc" }, /number/],
    [{ s: "" }, /number/],
    [{ s: NaN }, /number/],
    [{ s: Infinity }, /between 0 and 4|number/],
    [{ s: {} }, /number/],
    [{ a: 5 }, /between 0 and \d+/], // an automatic question can be overruled, but within its marks
    [{ nope: 1 }, /isn't part/],
  ];
  for (const [marks, pattern] of cases) {
    const out = applyManualMarks(base(), marks);
    assert.match(out.error || "", pattern, JSON.stringify(marks));
  }
  assert.match(applyManualMarks(base(), null).error, /object/);
  assert.match(applyManualMarks(base(), []).error, /object/);
});

test("a blank written answer can't be graded", () => {
  const per = gradeAttempt({ questions: [written("s")], answers: [] });
  assert.match(applyManualMarks(per, { s: 2 }).error, /blank/);
});

test("one bad mark rejects the whole request, so nothing is half-applied", () => {
  const per = base();
  const out = applyManualMarks(per, { s: 2, c: 99 });
  assert.ok(out.error);
  assert.equal(out.perQuestion, undefined);
});

// ---------- review ----------
test("review rows say what happened to each question", () => {
  const questions = [mcq("a"), mcq("b"), mcq("u"), written("p"), written("g"), written("blank")];
  const answers = [ans("a", "B"), ans("b", "A"), ans("p", "text"), ans("g", "text")];
  let per = gradeAttempt({ questions, answers, negativeMarking: NEG });
  per = applyManualMarks(per, { g: 3 }).perQuestion;
  const rows = buildReview({ perQuestion: per, questions, answers, includeAnswers: true });

  assert.deepEqual(rows.map((r) => r.status), ["correct", "wrong", "unanswered", "pending", "graded", "unanswered"]);
  assert.deepEqual(rows.map((r) => r.number), [1, 2, 3, 4, 5, 6]);
  assert.equal(rows[1].yourAnswer, "A");
  assert.equal(rows[0].correctAnswer, "B");
  assert.equal(rows[4].awarded, 3);
});

test("without includeAnswers the review never carries the answer key", () => {
  const questions = [mcq("a", { explanation: "because" })];
  const answers = [ans("a", "A")];
  const per = gradeAttempt({ questions, answers });
  const rows = buildReview({ perQuestion: per, questions, answers, includeAnswers: false });
  assert.equal("correctAnswer" in rows[0], false);
  assert.equal("explanation" in rows[0], false);
  assert.equal(JSON.stringify(rows).includes("because"), false);
});

test("a question deleted since the attempt still shows up, without crashing", () => {
  const questions = [mcq("a")];
  const answers = [ans("a", "B")];
  const per = gradeAttempt({ questions, answers });
  const rows = buildReview({ perQuestion: per, questions: [], answers, includeAnswers: true });
  assert.match(rows[0].text, /no longer available/);
  assert.equal(statusOf(per[0]), "correct");
});

// ---------- coding questions run against test cases ----------
const coding = (id, marks = 6) => ({ _id: id, type: "coding", text: `Q ${id}`, options: [], correctAnswer: "pseudo", marks });

test("coding answers earn marks in proportion to the tests passed", () => {
  const q = [coding("c")];
  const run = (passed, total) => grade(q, [ans("c", "code")], undefined, { c: { passed, total } });
  assert.equal(run(3, 3).score, 6);
  assert.equal(run(1, 3).score, 2);
  assert.equal(run(0, 3).score, 0);
  assert.equal(run(1, 3).pendingCount, 0);
  assert.deepEqual(run(1, 3).per[0].codeRun, { passed: 1, total: 3 });
});

test("a coding answer that couldn't be run, or has no result, still waits for a teacher", () => {
  const q = [coding("c")];
  assert.equal(grade(q, [ans("c", "code")], undefined, {}).pendingCount, 1);
  assert.equal(grade(q, [ans("c", "code")], undefined, { c: { passed: 0, total: 0 } }).pendingCount, 1);
});

test("a blank coding answer is zero even if a result exists, and negative marking never touches code", () => {
  const q = [coding("c")];
  assert.equal(grade(q, [], undefined, { c: { passed: 3, total: 3 } }).score, 0);
  assert.equal(grade(q, [ans("c", "code")], NEG, { c: { passed: 0, total: 3 } }).rawScore, 0);
});

test("a teacher can still change the mark of an auto-run coding answer", () => {
  const per = gradeAttempt({ questions: [coding("c")], answers: [ans("c", "code")], codeResults: { c: { passed: 1, total: 3 } } });
  const out = applyManualMarks(per, { c: 5 });
  assert.equal(summarize(out.perQuestion).score, 5);
  assert.deepEqual(buildReview({ perQuestion: per, questions: [coding("c")], answers: [ans("c", "code")], includeAnswers: false })[0].codeRun, { passed: 1, total: 3 });
});

test("a teacher can overrule an automatic mark and go back to it", () => {
  // a wrong answer with negative marking: the system gave -1
  const per = gradeAttempt({ questions: [mcq("a")], answers: [ans("a", "A")], negativeMarking: NEG });
  assert.equal(per[0].awarded, -1);

  const changed = applyManualMarks(per, { a: 2 }).perQuestion;
  assert.equal(changed[0].awarded, 2);
  assert.equal(changed[0].overridden, true);
  assert.equal(changed[0].autoAwarded, -1);
  assert.equal(summarize(changed).score, 2);

  // the same mark again changes nothing
  assert.deepEqual(applyManualMarks(changed, { a: 2 }).perQuestion, changed);

  // blank (null) puts the automatic mark back
  const back = applyManualMarks(changed, { a: null }).perQuestion[0];
  assert.equal(back.awarded, -1);
  assert.equal(back.overridden, undefined);
  assert.equal(back.autoAwarded, undefined);

  // typing the automatic mark itself is not an override
  const same = applyManualMarks(gradeAttempt({ questions: [mcq("a")], answers: [ans("a", "B")], negativeMarking: NEG }), { a: 2 });
  assert.equal(same.perQuestion[0].overridden, undefined);
});
