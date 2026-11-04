// Languages offered in the code editor. `monaco` is the editor's own id for
// syntax colours. Which of them can be RUN depends on the server (JavaScript in
// its own sandbox, the rest through a Judge0 server); the server sends that
// list with the assessment. Code that can't be run is checked after submitting.
// Keep ids in step with server/utils/codeLanguages.js.
export const LANGUAGES = [
  { id: "javascript", label: "JavaScript", monaco: "javascript" },
  { id: "python", label: "Python", monaco: "python" },
  { id: "java", label: "Java", monaco: "java" },
  { id: "cpp", label: "C++", monaco: "cpp" },
  { id: "c", label: "C", monaco: "c" },
  { id: "csharp", label: "C#", monaco: "csharp" },
  { id: "typescript", label: "TypeScript", monaco: "typescript" },
  { id: "go", label: "Go", monaco: "go" },
  { id: "rust", label: "Rust", monaco: "rust" },
  { id: "kotlin", label: "Kotlin", monaco: "kotlin" },
  { id: "swift", label: "Swift", monaco: "swift" },
  { id: "php", label: "PHP", monaco: "php" },
  { id: "ruby", label: "Ruby", monaco: "ruby" },
  { id: "scala", label: "Scala", monaco: "scala" },
  { id: "dart", label: "Dart", monaco: "dart" },
  { id: "r", label: "R", monaco: "r" },
  { id: "sql", label: "SQL", monaco: "sql" },
  { id: "shell", label: "Shell / Bash", monaco: "shell" },
  { id: "plaintext", label: "Pseudocode / other", monaco: "plaintext" },
];

const BY_ID = new Map(LANGUAGES.map((l) => [l.id, l]));

export const DEFAULT_LANGUAGE = "javascript";
export const languageInfo = (id) => BY_ID.get(id) || BY_ID.get(DEFAULT_LANGUAGE);
export const languageLabel = (id) => languageInfo(id).label;
