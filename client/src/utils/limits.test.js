import { describe, it, expect } from "vitest";
import { DEFAULT_LIMITS, limitMessage, pickCategory } from "./limits";

const limits = { maxQuestionsPerRequest: 10, maxSectionsPerRequest: 2, allowedCategories: ["technical"] };

describe("limitMessage", () => {
  it("allows a request inside every limit, including exactly at them", () => {
    expect(limitMessage(limits, { category: "technical", sectionCount: 2, questionCount: 10 })).toBeNull();
  });

  it("names the first limit that is exceeded", () => {
    expect(limitMessage(limits, { category: "non-technical" })).toMatch(/non-technical category is currently turned off/);
    expect(limitMessage(limits, { sectionCount: 3 })).toBe("This platform allows at most 2 sections per request.");
    expect(limitMessage(limits, { questionCount: 11 })).toBe("This platform allows at most 10 questions per request.");
  });

  it("uses singular wording for a limit of one", () => {
    const one = { ...limits, maxQuestionsPerRequest: 1, maxSectionsPerRequest: 1 };
    expect(limitMessage(one, { sectionCount: 2 })).toMatch(/at most 1 section per request/);
    expect(limitMessage(one, { questionCount: 2 })).toMatch(/at most 1 question per request/);
  });

  it("falls back to the defaults when limits haven't loaded", () => {
    expect(limitMessage(undefined, { questionCount: 100 })).toBeNull();
    expect(limitMessage(undefined, { questionCount: 101 })).toMatch(/at most 100 questions/);
  });
});

describe("pickCategory", () => {
  it("keeps an allowed category and moves off a disallowed one", () => {
    expect(pickCategory("technical", limits)).toBe("technical");
    expect(pickCategory("non-technical", limits)).toBe("technical");
    expect(pickCategory("technical", DEFAULT_LIMITS)).toBe("technical");
  });
});
