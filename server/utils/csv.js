/**
 * csv.js - small CSV writer for exports that open cleanly in Excel.
 *
 * Text that came from a student (names, emails) is untrusted: a cell that
 * starts with = + - @ (or a tab / carriage return) is run as a formula by
 * Excel and Sheets, so such text gets a leading apostrophe. Numbers are
 * written as-is, so a real "-0.5" stays a number.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  let s = String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// rows: array of arrays. The BOM makes Excel read the file as UTF-8, so
// non-English names don't turn into gibberish.
function toCsv(rows) {
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// 125 -> "2:05"
function formatDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "";
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

module.exports = { toCsv, cell, formatDuration };
