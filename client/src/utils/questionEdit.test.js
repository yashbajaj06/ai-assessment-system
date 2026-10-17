import { describe, it, expect } from "vitest";
import {
  toggleCorrect,
  renameOption,
  removeOption,
  changeType,
  validateQuestion,
  validateQuestions,
  addQuestion,
  canMove,
  moveQuestion,
  recompute,
  toPayload,
  withKeys,
} from "./questionEdit";

const mcq = (extra = {}) => ({ text: "Q?", type: "mcq", options: ["A", "B", "C", "D"], correctAnswer: "B", marks: 1, ...extra });
const msq = (extra = {}) => ({ text: "Q?", type: "msq", options: ["A", "B", "C", "D"], correctAnswer: "A, C", marks: 2, ...extra });

describe("choice answers stay in step with the options", () => {
  it("single-answer: picking an option replaces the answer", () => {
    expect(toggleCorrect(mcq(), 2).correctAnswer).toBe("C");
  });

  it("multi-answer: toggling adds and removes", () => {
    expect(toggleCorrect(msq(), 1).correctAnswer).toBe("A, B, C");
    expect(toggleCorrect(msq(), 0).correctAnswer).toBe("C");
  });

  it("an empty option can't be marked correct", () => {
    const q = mcq({ options: ["A", "", "C", "D"] });
    expect(toggleCorrect(q, 1)).toBe(q);
  });

  it("renaming a correct option keeps it correct", () => {
    expect(renameOption(mcq(), 1, "Bee").correctAnswer).toBe("Bee");
    expect(renameOption(msq(), 2, "Sea").correctAnswer).toBe("A, Sea");
  });

  it("removing an option before the correct one keeps the right answer", () => {
    const q = removeOption(mcq(), 0);
    expect(q.options).toEqual(["B", "C", "D"]);
    expect(q.correctAnswer).toBe("B");
    expect(removeOption(mcq(), 1).correctAnswer).toBe("");
  });
});

describe("changeType", () => {
  it("MCQ -> multiple-answer keeps the answer; -> short answer clears the options", () => {
    const toMsq = changeType(mcq(), "msq");
    expect(toMsq.type).toBe("msq");
    expect(toMsq.correctAnswer).toBe("B");
    const toShort = changeType(mcq(), "short");
    expect(toShort.options).toEqual([]);
  });

  it("multiple-answer -> single keeps only the first correct option", () => {
    expect(changeType(msq(), "mcq").correctAnswer).toBe("A");
  });

  it("drops a leftover custom prompt once the type is changed by hand", () => {
    expect(changeType(mcq({ customPrompt: "true/false" }), "short").customPrompt).toBeUndefined();
  });
});

describe("validateQuestion", () => {
  it("accepts a complete question", () => {
    expect(validateQuestion(mcq())).toBeNull();
    expect(validateQuestion({ text: "Explain.", type: "short", marks: 3, options: [] })).toBeNull();
  });

  it("explains what is missing", () => {
    expect(validateQuestion(mcq({ text: "  " }))).toMatch(/question text/);
    expect(validateQuestion(mcq({ marks: 0 }))).toMatch(/marks greater than 0/);
    expect(validateQuestion(mcq({ options: ["A", "", "", ""] }))).toMatch(/at least 2 options/);
    expect(validateQuestion(mcq({ options: ["A", "a", "C", "D"] }))).toMatch(/identical options/);
    expect(validateQuestion(mcq({ correctAnswer: "" }))).toMatch(/correct option marked/);
    expect(validateQuestion(msq({ correctAnswer: "" }))).toMatch(/at least one correct option/);
  });

  it("validateQuestions reports the first bad question by position and key", () => {
    const qs = [{ ...mcq(), _key: "k1" }, { ...mcq({ text: "" }), _key: "k2" }];
    expect(validateQuestions(qs)).toMatchObject({ index: 1, key: "k2" });
    expect(validateQuestions([qs[0]])).toBeNull();
  });
});

describe("adding and moving", () => {
  const section = (label, extra) => withKeys([mcq({ section: label, ...extra })]);

  it("a new question joins the last question of its type", () => {
    const qs = [...withKeys([mcq({ section: "A" }), { ...msq(), section: "B" }, mcq({ section: "A" })])];
    const { questions, newKey } = addQuestion(qs, "mcq");
    expect(questions).toHaveLength(4);
    expect(questions[3]._key).toBe(newKey);
    expect(questions[3].section).toBe("A");
  });

  it("moves only swap inside a section", () => {
    const qs = withKeys([mcq({ section: "A", text: "1" }), mcq({ section: "A", text: "2" }), mcq({ section: "B", text: "3" })]);
    expect(canMove(qs, qs[0]._key, 1)).toBe(true);
    expect(canMove(qs, qs[1]._key, 1)).toBe(false); // would cross into section B
    expect(canMove(qs, qs[0]._key, -1)).toBe(false); // top of the list
    expect(moveQuestion(qs, qs[0]._key, 1).map((q) => q.text)).toEqual(["2", "1", "3"]);
    expect(moveQuestion(qs, qs[1]._key, 1)).toBe(qs);
  });

  it("section() helper builds keyed questions", () => {
    expect(section("A")[0]._key).toBeTruthy();
  });
});

describe("totals", () => {
  it("recompute derives counts and marks from the questions", () => {
    const a = {
      sections: [{ label: "A", count: 99 }, { label: "Gone", count: 5 }],
      questions: [mcq({ section: "A", marks: 2 }), mcq({ section: "A", marks: "1.5" }), mcq({ section: "A", marks: 0 })],
    };
    const r = recompute(a);
    expect(r.totalQuestions).toBe(3);
    expect(r.totalMarks).toBe(4.5); // 2 + 1.5 + (invalid -> 1)
    expect(r.sections).toEqual([{ label: "A", count: 3 }]); // empty sections disappear
  });

  it("toPayload strips client keys and sends real numbers", () => {
    const out = toPayload({ questions: withKeys([mcq({ marks: "3" })]) });
    expect(out.questions[0]._key).toBeUndefined();
    expect(out.questions[0].marks).toBe(3);
    expect(out.totalMarks).toBe(3);
  });
});
