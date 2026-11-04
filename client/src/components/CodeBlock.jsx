import { languageLabel } from "../utils/codeLanguages";

// A coding answer as code: monospace, indentation kept, with its language.
export default function CodeBlock({ code, language, className = "" }) {
  return (
    <div className={`overflow-hidden rounded-lg border border-slate-200 ${className}`}>
      {language && <p className="border-b border-slate-200 bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-500">{languageLabel(language)}</p>}
      <pre className="max-h-96 overflow-auto bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800">{code}</pre>
    </div>
  );
}
