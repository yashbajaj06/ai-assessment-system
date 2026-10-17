// Display helpers for the admin analytics. Pure functions, so they're tested
// without a browser.

// One-hue ramp (the app's brand blue), light -> dark. Zero stays a neutral
// near-surface tone so "nothing happened" recedes instead of looking like data.
export const HEAT_RAMP = ["#d3ddff", "#aebcff", "#8093ff", "#5b6cf9", "#4450e0", "#363fb3", "#2c3390"];
const EMPTY_CELL = "#f1f3fb";
const INK_DARK = "#1e2447";
const INK_LIGHT = "#ffffff";

// Cell colors for a count, relative to the busiest cell. Text switches to
// white once the fill is dark enough that dark text would be hard to read.
export function heatColor(count, max) {
  if (!count || !max) return { background: EMPTY_CELL, color: INK_DARK };
  const ratio = Math.min(1, count / max);
  const index = Math.min(HEAT_RAMP.length - 1, Math.max(0, Math.ceil(ratio * HEAT_RAMP.length) - 1));
  return { background: HEAT_RAMP[index], color: index >= 3 ? INK_LIGHT : INK_DARK };
}

// "+12.5%", "-3%", "no change", or "new" when there was nothing to compare to.
// The arrow is a shape, so direction never depends on color alone.
export function formatChange(change) {
  if (change === null || change === undefined) return { label: "new", arrow: "●" };
  if (change === 0) return { label: "no change", arrow: "■" };
  const rounded = Math.abs(change) >= 100 ? Math.round(change) : change;
  const sign = change > 0 ? "+" : "−";
  return { label: `${sign}${Math.abs(rounded)}%`, arrow: change > 0 ? "▲" : "▼" };
}

// "2026-10-09" -> "Oct 9" (UTC, so it matches how the server buckets days).
export function shortDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
