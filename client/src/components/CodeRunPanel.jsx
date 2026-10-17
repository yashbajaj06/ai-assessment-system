import { useState } from "react";
import api from "../api/axios";

// "Run on examples" for a coding question: runs the student's code on the
// examples the teacher made visible and shows what happened on each. It never
// marks anything, and the hidden tests stay hidden.
const REASONS = {
  timeout: "took too long (limit 2 seconds)",
  output: "printed too much",
  error: "crashed",
};

export default function CodeRunPanel({ slug, questionId, code, getToken }) {
  const [state, setState] = useState({ busy: false, data: null, error: "" });

  async function run() {
    setState({ busy: true, data: null, error: "" });
    try {
      const res = await api.post(`/assessments/shared/${slug}/run-code`, { attemptToken: getToken(), questionId, code });
      setState({ busy: false, data: res.data, error: "" });
    } catch (err) {
      setState({ busy: false, data: null, error: err.friendlyMessage || "Could not run your code." });
    }
  }

  const { busy, data, error } = state;
  return (
    <div className="mt-2">
      <button type="button" onClick={run} disabled={busy || !code.trim()} className="btn-secondary !py-1.5 !px-3 text-xs disabled:opacity-50">
        {busy ? "Running..." : "Run on examples"}
      </button>
      {!code.trim() && <span className="ml-2 text-[11px] text-slate-400">Write some code first.</span>}
      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-600">
          {error}
        </p>
      )}
      {data && (
        <div className="mt-2 space-y-2 text-xs" aria-live="polite">
          <p className={`font-semibold ${data.passed === data.total ? "text-emerald-700" : "text-amber-700"}`}>
            {data.passed} of {data.total} examples passed
            <span className="ml-2 font-normal text-slate-400">
              {data.runsLeft} run{data.runsLeft === 1 ? "" : "s"} left. The real marking also uses hidden tests.
            </span>
          </p>
          {data.results.map((r, i) => (
            <div key={i} className={`rounded-lg border p-2 font-mono ${r.passed ? "border-emerald-200 bg-emerald-50/60" : "border-rose-200 bg-rose-50/60"}`}>
              <p className="font-sans font-semibold">{r.passed ? "Passed" : "Failed"} - example {i + 1}</p>
              <p className="whitespace-pre-wrap break-all">input: {r.input || "(empty)"}</p>
              <p className="whitespace-pre-wrap break-all">expected: {r.expectedOutput}</p>
              {!r.passed && !r.reason && <p className="whitespace-pre-wrap break-all">your output: {r.actual.trim() || "(nothing)"}</p>}
              {r.reason && (
                <p className="font-sans text-rose-600">
                  Your program {REASONS[r.reason] || "failed"}
                  {r.message ? `: ${r.message}` : ""}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
