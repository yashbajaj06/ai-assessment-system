import { useState } from "react";
import api from "../api/axios";
import { languageLabel } from "../utils/codeLanguages";

// Running code from the editor, in any language the server can run:
//  - "Run" runs it once on the input typed in the box and shows the output,
//    or the compile / runtime error exactly as the language reports it.
//  - "Run on examples" runs it on the examples the teacher made visible.
// Neither marks anything, and the hidden tests stay hidden.
const REASONS = {
  compile: "didn't compile",
  timeout: "took too long and was stopped",
  output: "printed too much",
  error: "crashed",
  memory: "used too much memory",
};

function ErrorBox({ reason, message }) {
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2">
      <p className="font-sans text-xs font-semibold text-rose-700">Your program {REASONS[reason] || "failed"}</p>
      {message && <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-rose-800">{message}</pre>}
    </div>
  );
}

export default function CodeRunPanel({ slug, questionId, code, language = "javascript", getToken, hasExamples = true }) {
  const [stdin, setStdin] = useState("");
  const [state, setState] = useState({ busy: "", examples: null, free: null, error: "", runsLeft: null });

  async function go(kind) {
    setState((s) => ({ ...s, busy: kind, error: "" }));
    try {
      const body = { attemptToken: getToken(), questionId, code, language };
      if (kind === "free") Object.assign(body, { custom: true, stdin });
      const res = await api.post(`/assessments/shared/${slug}/run-code`, body);
      setState((s) => ({
        ...s,
        busy: "",
        runsLeft: res.data.runsLeft,
        ...(kind === "free" ? { free: res.data } : { examples: res.data }),
      }));
    } catch (err) {
      setState((s) => ({ ...s, busy: "", error: err.friendlyMessage || "Could not run your code." }));
    }
  }

  const { busy, examples, free, error, runsLeft } = state;
  const empty = !code.trim();
  return (
    <div className="mt-3 space-y-2 text-xs">
      <div>
        <label htmlFor={`stdin-${questionId}`} className="mb-1 block font-semibold text-slate-600">
          Input for your program <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <textarea
          id={`stdin-${questionId}`}
          rows={2}
          value={stdin}
          onChange={(e) => setStdin(e.target.value)}
          spellCheck={false}
          placeholder="Type what your program should read, then press Run"
          className="input-field font-mono text-xs"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => go("free")} disabled={!!busy || empty} className="btn-primary !py-1.5 !px-4 text-xs disabled:opacity-50">
          {busy === "free" ? "Running..." : `Run ${languageLabel(language)}`}
        </button>
        {hasExamples && (
          <button type="button" onClick={() => go("examples")} disabled={!!busy || empty} className="btn-secondary !py-1.5 !px-3 text-xs disabled:opacity-50">
            {busy === "examples" ? "Running..." : "Run on examples"}
          </button>
        )}
        {empty && <span className="text-[11px] text-slate-400">Write some code first.</span>}
        {runsLeft !== null && !empty && (
          <span className="text-[11px] text-slate-400">
            {runsLeft} run{runsLeft === 1 ? "" : "s"} left
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-rose-600">
          {error}
        </p>
      )}

      {free && (
        <div aria-live="polite" className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <p className="mb-1 font-semibold text-slate-600">Output</p>
          {free.ok ? (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-slate-800">{free.stdout || "(nothing printed)"}</pre>
          ) : (
            <>
              {free.stdout && <pre className="mb-2 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-slate-800">{free.stdout}</pre>}
              <ErrorBox reason={free.reason} message={free.message} />
            </>
          )}
        </div>
      )}

      {examples && (
        <div className="space-y-2" aria-live="polite">
          <p className={`font-semibold ${examples.passed === examples.total ? "text-emerald-700" : "text-amber-700"}`}>
            {examples.passed} of {examples.total} examples passed
            <span className="ml-2 font-normal text-slate-400">The real marking also uses hidden tests.</span>
          </p>
          {examples.results.map((r, i) => (
            <div key={i} className={`rounded-lg border p-2 font-mono ${r.passed ? "border-emerald-200 bg-emerald-50/60" : "border-rose-200 bg-rose-50/60"}`}>
              <p className="font-sans font-semibold">{r.passed ? "Passed" : "Failed"} - example {i + 1}</p>
              <p className="whitespace-pre-wrap break-all">input: {r.input || "(empty)"}</p>
              <p className="whitespace-pre-wrap break-all">expected: {r.expectedOutput}</p>
              {!r.passed && !r.reason && <p className="whitespace-pre-wrap break-all">your output: {r.actual.trim() || "(nothing)"}</p>}
              {r.reason && <div className="mt-1 font-sans"><ErrorBox reason={r.reason} message={r.message} /></div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
