import { describe, it, expect } from "vitest";
import { blobErrorMessage, slugifyFilename } from "./download";

describe("slugifyFilename", () => {
  it("makes a safe, readable file name", () => {
    expect(slugifyFilename("Operating Systems!!")).toBe("operating-systems");
    expect(slugifyFilename("  C++ / Java  ")).toBe("c-java");
  });

  it("falls back to 'assessment' when nothing usable is left", () => {
    expect(slugifyFilename("")).toBe("assessment");
    expect(slugifyFilename("!!!")).toBe("assessment");
    expect(slugifyFilename(undefined)).toBe("assessment");
  });
});

describe("blobErrorMessage", () => {
  it("reads the real reason out of a JSON error that arrived as a Blob", async () => {
    const err = { friendlyMessage: "Something went wrong.", response: { data: new Blob([JSON.stringify({ message: "Format must be pdf or docx." })]) } };
    expect(await blobErrorMessage(err, "Download failed.")).toBe("Format must be pdf or docx.");
  });

  it("keeps the friendly message when the Blob isn't JSON", async () => {
    const err = { friendlyMessage: "Server is down.", response: { data: new Blob(["<html>502</html>"]) } };
    expect(await blobErrorMessage(err, "Download failed.")).toBe("Server is down.");
  });

  it("uses the fallback when there is nothing else", async () => {
    expect(await blobErrorMessage({}, "Download failed.")).toBe("Download failed.");
  });
});
