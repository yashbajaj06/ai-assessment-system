import { describe, it, expect } from "vitest";
import { extractSlug, parseReceipt } from "./shareLink";

describe("extractSlug", () => {
  it("accepts a bare code", () => {
    expect(extractSlug("Ab3dE9xYz1")).toBe("Ab3dE9xYz1");
    expect(extractSlug("  Ab3dE9xYz1  ")).toBe("Ab3dE9xYz1");
    expect(extractSlug("a_b-c9XyZ1")).toBe("a_b-c9XyZ1");
  });

  it("pulls the code out of a full link", () => {
    expect(extractSlug("https://my-app.vercel.app/attempt/Ab3dE9xYz1")).toBe("Ab3dE9xYz1");
    expect(extractSlug("http://localhost:5173/attempt/Ab3dE9xYz1/")).toBe("Ab3dE9xYz1");
    expect(extractSlug("/attempt/Ab3dE9xYz1")).toBe("Ab3dE9xYz1");
  });

  it("ignores a leaderboard suffix, query string and hash", () => {
    expect(extractSlug("https://x.com/attempt/Ab3dE9xYz1/leaderboard")).toBe("Ab3dE9xYz1");
    expect(extractSlug("https://x.com/attempt/Ab3dE9xYz1?utm=1#top")).toBe("Ab3dE9xYz1");
  });

  it("returns an empty string for anything that isn't a code", () => {
    for (const v of ["", "   ", null, undefined, "abc", "has spaces here", "https://x.com/history", "a/b/c", "<script>alert(1)</script>"]) {
      expect(extractSlug(v)).toBe("");
    }
  });
});

describe("parseReceipt", () => {
  it("splits a receipt into the link code and the submission id", () => {
    expect(parseReceipt("Ab3dE9xYz1.AbCdEfGhIjKlMnOp")).toEqual({ slug: "Ab3dE9xYz1", receiptId: "AbCdEfGhIjKlMnOp" });
    expect(parseReceipt("  Ab3dE9xYz1.AbCdEfGhIjKlMnOp \n")).toEqual({ slug: "Ab3dE9xYz1", receiptId: "AbCdEfGhIjKlMnOp" });
  });

  it("rejects anything else, including a plain link code", () => {
    for (const v of ["", null, undefined, "Ab3dE9xYz1", "Ab3dE9xYz1.short", "a.b", "Ab3dE9xYz1/AbCdEfGhIjKlMnOp", "x.y.z"]) {
      expect(parseReceipt(v)).toBeNull();
    }
  });
});
