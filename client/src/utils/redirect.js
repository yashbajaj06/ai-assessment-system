// Where to go after logging in. The "next" value comes from the address bar,
// so it can be anything a link creator typed - only same-site paths are kept,
// otherwise a crafted link could send a freshly logged-in user to another site.
export function safeNext(raw, fallback = "/") {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (value.length === 0 || value.length > 500) return fallback;
  if (!value.startsWith("/")) return fallback; // no other sites, no javascript: or data: links
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback; // "//evil.com" is protocol-relative
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback; // control characters and backslashes
  const path = value.split(/[?#]/)[0];
  if (path === "/login" || path === "/signup") return fallback; // would just loop
  return value;
}

// "/login?next=/attempt/abc" for a page the visitor wanted.
export function loginPath(nextPath) {
  const next = safeNext(nextPath, "");
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

export function signupPath(nextPath) {
  const next = safeNext(nextPath, "");
  return next ? `/signup?next=${encodeURIComponent(next)}` : "/signup";
}
