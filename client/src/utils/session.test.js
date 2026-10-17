import { describe, it, expect, beforeEach } from "vitest";
import { getToken, setToken, replaceToken, clearToken } from "./session";

// A tiny stand-in for the browser's two storages (the tests run in plain Node).
function fakeStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
  };
}

beforeEach(() => {
  globalThis.window = { localStorage: fakeStorage(), sessionStorage: fakeStorage() };
});

describe("session token storage", () => {
  it("survives storage being blocked", () => {
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
    globalThis.window = { localStorage: blocked, sessionStorage: blocked };
    expect(() => setToken("a", true)).not.toThrow();
    expect(getToken()).toBeNull();
    expect(() => clearToken()).not.toThrow();
    expect(() => replaceToken("b")).not.toThrow();
  });

  it("remember me keeps the token in localStorage only", () => {
    setToken("abc", true);
    expect(window.localStorage.getItem("aas_token")).toBe("abc");
    expect(window.sessionStorage.getItem("aas_token")).toBeNull();
    expect(getToken()).toBe("abc");
  });

  it("without remember me the token lives in sessionStorage only", () => {
    setToken("abc", false);
    expect(window.sessionStorage.getItem("aas_token")).toBe("abc");
    expect(window.localStorage.getItem("aas_token")).toBeNull();
    expect(getToken()).toBe("abc");
  });

  it("a new login replaces the old token wherever it was", () => {
    setToken("old", true);
    setToken("new", false);
    expect(window.localStorage.getItem("aas_token")).toBeNull();
    expect(getToken()).toBe("new");
  });

  it("a refreshed token stays in the same place", () => {
    setToken("a", false);
    replaceToken("b");
    expect(window.sessionStorage.getItem("aas_token")).toBe("b");
    expect(window.localStorage.getItem("aas_token")).toBeNull();
    setToken("c", true);
    replaceToken("d");
    expect(window.localStorage.getItem("aas_token")).toBe("d");
  });

  it("clearToken removes it everywhere and nothing is returned afterwards", () => {
    setToken("a", true);
    window.sessionStorage.setItem("aas_token", "b");
    clearToken();
    expect(getToken()).toBeNull();
  });
});
