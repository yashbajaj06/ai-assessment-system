// Pulls the assessment code out of whatever a student pastes: the full link
// ("https://site.com/attempt/Ab3dE9xYz1"), a link with extras ("/attempt/Ab3dE9xYz1/leaderboard?x=1"),
// or just the code itself. Returns "" when it doesn't look like one.
const SLUG = /^[A-Za-z0-9_-]{6,40}$/;

export function extractSlug(input) {
  let text = String(input ?? "").trim();
  if (!text) return "";

  text = text.split(/[?#]/)[0];
  const marker = text.toLowerCase().lastIndexOf("/attempt/");
  if (marker !== -1) text = text.slice(marker + "/attempt/".length);
  text = text.replace(/^\/+|\/+$/g, "").split("/")[0];

  return SLUG.test(text) ? text : "";
}

// The receipt a student gets after submitting looks like "<link code>.<submission id>".
// It is what lets them look their result up once the teacher has published it.
const RECEIPT = /^([A-Za-z0-9_-]{6,40})\.([A-Za-z0-9_-]{16})$/;

export function parseReceipt(input) {
  const match = RECEIPT.exec(String(input ?? "").trim());
  return match ? { slug: match[1], receiptId: match[2] } : null;
}
