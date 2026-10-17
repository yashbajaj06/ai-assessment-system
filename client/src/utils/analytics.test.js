import { describe, it, expect } from "vitest";
import { HEAT_RAMP, heatColor, formatChange, shortDate } from "./analytics";

describe("heatColor", () => {
  it("shows empty cells as a neutral tone, never as data", () => {
    expect(heatColor(0, 10).background).toBe("#f1f3fb");
    expect(heatColor(5, 0).background).toBe("#f1f3fb");
  });

  it("runs the one-hue ramp from lightest to darkest as counts rise", () => {
    expect(heatColor(1, 10).background).toBe(HEAT_RAMP[0]);
    expect(heatColor(10, 10).background).toBe(HEAT_RAMP[HEAT_RAMP.length - 1]);
    const steps = [1, 3, 5, 7, 10].map((n) => HEAT_RAMP.indexOf(heatColor(n, 10).background));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });

  it("switches to white text once the fill is dark", () => {
    expect(heatColor(1, 10).color).toBe("#1e2447");
    expect(heatColor(10, 10).color).toBe("#ffffff");
    // the switch point: the 3rd ramp step (#8093ff) still takes dark text, the 4th (#5b6cf9) takes white
    expect(heatColor(3, 10)).toEqual({ background: "#8093ff", color: "#1e2447" });
    expect(heatColor(5, 10)).toEqual({ background: "#5b6cf9", color: "#ffffff" });
  });

  it("never goes off the end of the ramp", () => {
    expect(HEAT_RAMP).toContain(heatColor(999, 10).background);
  });
});

describe("formatChange", () => {
  it("uses a shape for direction, so it never relies on color", () => {
    expect(formatChange(25.4)).toEqual({ label: "+25.4%", arrow: "▲" });
    expect(formatChange(-3)).toEqual({ label: "−3%", arrow: "▼" });
    expect(formatChange(0)).toEqual({ label: "no change", arrow: "■" });
  });

  it("calls a change with nothing to compare against 'new'", () => {
    expect(formatChange(null).label).toBe("new");
    expect(formatChange(undefined).label).toBe("new");
  });

  it("rounds big swings to whole percents", () => {
    expect(formatChange(733.3).label).toBe("+733%");
  });
});

describe("shortDate", () => {
  it("formats a UTC day without shifting it by time zone", () => {
    expect(shortDate("2026-10-09")).toBe("Oct 9");
    expect(shortDate("2026-01-01")).toBe("Jan 1");
  });

  it("returns unreadable input unchanged", () => {
    expect(shortDate("nope")).toBe("nope");
  });
});
