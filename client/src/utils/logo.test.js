import { describe, it, expect } from "vitest";
import { fitWithin, checkLogoFile, LOGO_MAX_WIDTH, LOGO_MAX_HEIGHT, MAX_INPUT_BYTES } from "./logo";

describe("fitWithin", () => {
  it("shrinks to the box while keeping the aspect ratio", () => {
    expect(fitWithin(800, 200)).toEqual({ width: 400, height: 100 });
    expect(fitWithin(100, 400)).toEqual({ width: 40, height: 160 });
  });

  it("never enlarges a small image", () => {
    expect(fitWithin(50, 20)).toEqual({ width: 50, height: 20 });
  });

  it("always returns at least one pixel", () => {
    const { width, height } = fitWithin(10000, 1);
    expect(width).toBeLessThanOrEqual(LOGO_MAX_WIDTH);
    expect(height).toBeGreaterThanOrEqual(1);
    expect(fitWithin(1, 10000).height).toBeLessThanOrEqual(LOGO_MAX_HEIGHT);
  });
});

describe("checkLogoFile", () => {
  it("accepts common raster images", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) {
      expect(checkLogoFile({ type, size: 1000 })).toBeNull();
    }
  });

  it("refuses missing, non-raster and oversized files", () => {
    expect(checkLogoFile(null)).toMatch(/Choose an image/);
    expect(checkLogoFile({ type: "image/svg+xml", size: 10 })).toMatch(/PNG, JPEG, WebP or GIF/);
    expect(checkLogoFile({ type: "application/pdf", size: 10 })).toMatch(/PNG, JPEG, WebP or GIF/);
    expect(checkLogoFile({ type: "image/png", size: MAX_INPUT_BYTES + 1 })).toMatch(/too large/);
  });
});
