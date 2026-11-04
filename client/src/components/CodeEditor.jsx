import { lazy, Suspense, useCallback, useState } from "react";
import { LANGUAGES, languageInfo } from "../utils/codeLanguages";

const MonacoEditor = lazy(() => import("./MonacoEditor"));

const THEME_KEY = "codeEditorTheme";
function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "dark";
  } catch {
    return false;
  }
}

// Phones and tablets get a plain box: the full editor is hard to use on a touch screen.
function prefersPlain() {
  try {
    return window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 640;
  } catch {
    return false;
  }
}

// A code editor for a coding answer: language picker, syntax colours, line
// numbers, auto-indent, bracket matching, and a light/dark switch. Falls back
// to a plain text box when the editor can't load.
export default function CodeEditor({ value, onChange, language, onLanguageChange, runLanguages, disabled = false }) {
  const [plain, setPlain] = useState(prefersPlain);
  const [dark, setDark] = useState(readTheme);
  const [tall, setTall] = useState(false);
  const fail = useCallback(() => setPlain(true), []);
  const info = languageInfo(language);

  function toggleTheme() {
    setDark((d) => {
      try {
        localStorage.setItem(THEME_KEY, d ? "light" : "dark");
      } catch {
        /* fine - just not remembered */
      }
      return !d;
    });
  }

  // In the plain box, Tab should indent instead of jumping to the next field.
  function onKeyDown(e) {
    if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const el = e.target;
    const { selectionStart: a, selectionEnd: b } = el;
    onChange(value.slice(0, a) + "    " + value.slice(b));
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = a + 4;
    });
  }

  const height = tall ? 520 : 320;

  return (
    <div className={`overflow-hidden rounded-xl border ${dark && !plain ? "border-slate-700" : "border-slate-200"}`}>
      <div className={`flex flex-wrap items-center gap-2 border-b px-3 py-2 text-xs ${dark && !plain ? "border-slate-700 bg-slate-800 text-slate-200" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold">Language</span>
          <select
            value={language}
            onChange={(e) => onLanguageChange(e.target.value)}
            disabled={disabled}
            aria-label="Programming language"
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
          >
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
                {runLanguages && !runLanguages.includes(l.id) ? " (not runnable)" : ""}
              </option>
            ))}
          </select>
        </label>
        <span className="ml-auto flex items-center gap-2">
          {!plain && (
            <>
              <button type="button" onClick={() => setTall((t) => !t)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-700 hover:bg-slate-100">
                {tall ? "Smaller" : "Taller"}
              </button>
              <button type="button" onClick={toggleTheme} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-700 hover:bg-slate-100">
                {dark ? "Light" : "Dark"}
              </button>
            </>
          )}
        </span>
      </div>

      {plain ? (
        <textarea
          aria-label={`Your ${info.label} code`}
          placeholder={`Write your ${info.label} code here`}
          className="block w-full resize-y bg-white p-3 font-mono text-sm text-slate-800 outline-none"
          style={{ minHeight: 220 }}
          rows={10}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
        />
      ) : (
        <Suspense fallback={<p className="p-4 text-xs text-slate-400">Loading the code editor...</p>}>
          <MonacoEditor value={value} onChange={onChange} language={info.monaco} dark={dark} height={height} readOnly={disabled} onFail={fail} />
        </Suspense>
      )}

      {!plain && (
        <p className={`border-t px-3 py-1.5 text-[11px] ${dark ? "border-slate-700 bg-slate-800 text-slate-400" : "border-slate-200 bg-slate-50 text-slate-400"}`}>
          Tab indents. Press Ctrl+M to make Tab move to the next field instead.
        </p>
      )}
    </div>
  );
}
