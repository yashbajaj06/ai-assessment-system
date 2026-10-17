import { describe, it, expect } from "vitest";
import { safeNext, loginPath, signupPath } from "./redirect";

describe("safeNext", () => {
  it("keeps same-site paths, including query strings", () => {
    expect(safeNext("/attempt/abc123")).toBe("/attempt/abc123");
    expect(safeNext("/history?page=2#top")).toBe("/history?page=2#top");
    expect(safeNext("/")).toBe("/");
  });

  it("falls back for anything missing or not a string", () => {
    for (const v of [undefined, null, 5, {}, [], "", "   "]) expect(safeNext(v)).toBe("/");
    expect(safeNext(null, "/home")).toBe("/home");
  });

  it("refuses other sites in every disguise", () => {
    for (const v of [
      "https://evil.com",
      "http://evil.com/x",
      "//evil.com",
      "///evil.com",
      "/\\evil.com",
      "\\\\evil.com",
      "javascript:alert(1)",
      "data:text/html,hi",
      "evil.com",
      " //evil.com",
      "/ok\r\nLocation: https://evil.com",
      "/ok\u0000",
      "/a\\b",
    ]) {
      expect(safeNext(v), v).toBe("/");
    }
  });

  it("won't send someone back to the login or signup page", () => {
    expect(safeNext("/login")).toBe("/");
    expect(safeNext("/login?next=/x")).toBe("/");
    expect(safeNext("/signup")).toBe("/");
  });

  it("refuses absurdly long values", () => {
    expect(safeNext("/" + "a".repeat(600))).toBe("/");
  });
});

describe("loginPath / signupPath", () => {
  it("adds an encoded next only when it is safe", () => {
    expect(loginPath("/attempt/abc")).toBe("/login?next=%2Fattempt%2Fabc");
    expect(loginPath("/history?page=2")).toBe("/login?next=%2Fhistory%3Fpage%3D2");
    expect(loginPath("https://evil.com")).toBe("/login");
    expect(loginPath(undefined)).toBe("/login");
    expect(signupPath("/attempt/abc")).toBe("/signup?next=%2Fattempt%2Fabc");
    expect(signupPath("//evil.com")).toBe("/signup");
  });

  it("round-trips through safeNext", () => {
    const path = "/history?a=1&b=two words";
    const url = new URL(loginPath(path), "http://x");
    expect(safeNext(url.searchParams.get("next"))).toBe(path);
  });
});
