/**
 * codeLanguages.js
 * The languages a student can pick in the code editor.
 *
 * Every language here is accepted and stored with the answer, so a teacher (or
 * the AI marker) always knows what language the code is in. Which of them can
 * actually be RUN depends on the setup: JavaScript runs in the local sandbox,
 * the rest through a Judge0 server when one is configured (see codeRunner.js
 * and judge0.js). Code that can't be run is marked by the AI marker and the
 * teacher instead - it is never run unsandboxed.
 */
const LANGUAGES = [
  { id: "javascript", label: "JavaScript" },
  { id: "python", label: "Python" },
  { id: "java", label: "Java" },
  { id: "cpp", label: "C++" },
  { id: "c", label: "C" },
  { id: "csharp", label: "C#" },
  { id: "typescript", label: "TypeScript" },
  { id: "go", label: "Go" },
  { id: "rust", label: "Rust" },
  { id: "kotlin", label: "Kotlin" },
  { id: "swift", label: "Swift" },
  { id: "php", label: "PHP" },
  { id: "ruby", label: "Ruby" },
  { id: "scala", label: "Scala" },
  { id: "dart", label: "Dart" },
  { id: "r", label: "R" },
  { id: "sql", label: "SQL" },
  { id: "shell", label: "Shell / Bash" },
  { id: "plaintext", label: "Pseudocode / other" },
];

const BY_ID = new Map(LANGUAGES.map((l) => [l.id, l]));

// A language id from a request, or "" if it isn't one we know.
function cleanLanguage(raw) {
  const id = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return BY_ID.has(id) ? id : "";
}

// Code with no language recorded (older attempts) was always JavaScript.
function languageOrDefault(raw) {
  return cleanLanguage(raw) || "javascript";
}

const labelOf = (raw) => (BY_ID.get(languageOrDefault(raw)) || {}).label || "JavaScript";

module.exports = { LANGUAGES, cleanLanguage, languageOrDefault, labelOf };
