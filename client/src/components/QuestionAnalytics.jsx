import { useEffect, useState } from "react";
import api from "../api/axios";
import ThreeDCard from "./ThreeDCard";

function Bar({ value, tone }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

const toneFor = (p) => (p >= 70 ? "bg-emerald-500" : p >= 40 ? "bg-amber-500" : "bg-rose-500");

// Which questions the class found hard. `refreshKey` reloads it after grading.
export default function QuestionAnalytics({ assessmentId, refreshKey }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    api
      .get(`/assessments/${assessmentId}/question-analytics`)
      .then((res) => setData(res.data))
      .catch(() => setData(null));
  }, [assessmentId, refreshKey]);

  if (!data || data.attempts === 0) return null;
  const hard = new Set(data.hardest);

  return (
    <ThreeDCard className="mb-8 p-5">
      <h2 className="mb-1 text-lg font-bold text-slate-800">Question analysis</h2>
      <p className="mb-4 text-xs text-slate-500">
        Share of students who got each question right. Questions marked "re-teach" are the three the class missed most.
      </p>
      <div className="space-y-3">
        {data.questions.map((q) => (
          <div key={q.questionId}>
            <button className="w-full text-left" onClick={() => setOpen(open === q.questionId ? null : q.questionId)}>
              <div className="mb-1 flex items-start justify-between gap-3 text-sm">
                <span className="text-slate-700">
                  {q.number}. {q.text.length > 90 ? `${q.text.slice(0, 90)}...` : q.text}
                  {hard.has(q.questionId) && (
                    <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-600">re-teach</span>
                  )}
                </span>
                <span className="shrink-0 font-semibold text-slate-800">
                  {q.auto ? `${q.percentCorrect}%` : q.averagePercent === null ? "not graded" : `avg ${q.averagePercent}%`}
                </span>
              </div>
              {q.auto ? (
                <Bar value={q.percentCorrect} tone={toneFor(q.percentCorrect)} />
              ) : (
                <Bar value={q.averagePercent || 0} tone={toneFor(q.averagePercent || 0)} />
              )}
              <p className="mt-1 text-[11px] text-slate-400">
                {q.auto
                  ? `${q.correct} right · ${q.wrong} wrong · ${q.unanswered} skipped`
                  : `${q.graded} graded · ${q.pending} waiting · ${q.unanswered} skipped`}
              </p>
            </button>
            {open === q.questionId && q.options.length > 0 && (
              <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3 text-xs">
                {q.options.map((o) => (
                  <li key={o.option} className="flex items-center justify-between gap-3">
                    <span className={o.correct ? "font-semibold text-emerald-700" : "text-slate-600"}>
                      {o.option} {o.correct && "(correct)"}
                    </span>
                    <span className="text-slate-500">{o.count} chose it</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </ThreeDCard>
  );
}
