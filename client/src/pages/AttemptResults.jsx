import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";
import QuestionAnalytics from "../components/QuestionAnalytics";
import MarksheetButtons from "../components/MarksheetButtons";
import { marksText } from "../components/AttemptResult";
import { saveBlob, blobErrorMessage, slugifyFilename } from "../utils/download";

const fmtTime = (s) => (s === null || s === undefined ? "-" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

const SORTS = {
  newest: (a, b) => new Date(b.submittedAt) - new Date(a.submittedAt),
  score: (a, b) => b.score - a.score,
  name: (a, b) => a.respondentName.localeCompare(b.respondentName),
};

function Stat({ label, value }) {
  return (
    <ThreeDCard className="p-4 text-center">
      <p className="text-2xl font-extrabold text-brand-600">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </ThreeDCard>
  );
}

// The teacher's view of one student's paper, with a mark box for each written answer.
function AttemptDetail({ assessmentId, attemptId, onChanged }) {
  const [detail, setDetail] = useState(null);
  const [marks, setMarks] = useState({});
  const [initial, setInitial] = useState({}); // what each box held when loaded, to send only real changes
  const [busy, setBusy] = useState(false);

  const show = useCallback((data) => {
    setDetail(data);
    const m = {};
    data.questions.forEach((q) => {
      if (q.yourAnswer) m[q.questionId] = q.awarded === null || q.awarded === undefined ? "" : String(q.awarded);
    });
    setMarks(m);
    setInitial(m);
  }, []);

  useEffect(() => {
    api
      .get(`/assessments/${assessmentId}/attempts/${attemptId}`)
      .then((res) => show(res.data))
      .catch((err) => toast.error(err.friendlyMessage || "Could not load this attempt."));
  }, [assessmentId, attemptId, show]);

  if (!detail) return <p className="p-4 text-sm text-slate-400">Loading...</p>;

  // Every answered question can carry a mark here: written answers get graded,
  // and an automatic MCQ mark can be overruled.
  const gradable = detail.questions.filter((q) => q.yourAnswer);
  const finalized = !!detail.attempt.finalized;
  const waiting = detail.attempt.pendingCount || 0;
  const changed = gradable.filter((q) => (marks[q.questionId] ?? "") !== (initial[q.questionId] ?? ""));

  async function save() {
    for (const q of changed) {
      const v = marks[q.questionId];
      if (v === "" || v === undefined) continue;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > q.marks) {
        toast.error(`Question ${q.number}: marks must be between 0 and ${q.marks}.`);
        return false;
      }
    }
    if (changed.length === 0) return true;
    setBusy(true);
    try {
      const body = {};
      changed.forEach((q) => {
        const v = marks[q.questionId];
        body[q.questionId] = v === "" || v === undefined ? null : Number(v);
      });
      const res = await api.patch(`/assessments/${assessmentId}/attempts/${attemptId}/grade`, { marks: body });
      show(res.data);
      onChanged();
      toast.success("Marks saved.");
      return true;
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not save marks.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  // Saves any edited marks first, then publishes the result to the student.
  async function finalizeNow() {
    if (!(await save())) return;
    setBusy(true);
    try {
      const res = await api.post(`/assessments/${assessmentId}/attempts/${attemptId}/finalize`);
      show(res.data);
      onChanged();
      toast.success("Result finalized. The student can see it now.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not finalize.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 bg-slate-50/70 p-4">
      {detail.questions.map((q) => (
        <div key={q.questionId} className="rounded-lg border border-slate-100 bg-white p-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-medium text-slate-800">{q.number}. {q.text}</p>
            <span className="shrink-0 text-xs text-slate-400">
              {marksText(q.awarded, q.marks)}
              {q.codeRun && ` · ${q.codeRun.passed}/${q.codeRun.total} tests`}
              {q.overridden && <span className="ml-1 rounded-full bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-700">changed by you</span>}
            </span>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">
            <span className="font-semibold">Answer: </span>
            {q.yourAnswer || <em className="text-slate-400">none</em>}
          </p>
          {q.correctAnswer && (
            <p className="mt-1 whitespace-pre-wrap text-xs text-emerald-700">
              <span className="font-semibold">{q.auto ? "Correct: " : "Model answer: "}</span>
              {q.correctAnswer}
            </p>
          )}
          {q.yourAnswer && (
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
              <label htmlFor={`m-${q.questionId}`}>{q.auto ? "Marks (automatic, you can change it)" : "Marks"}</label>
              <input
                id={`m-${q.questionId}`}
                type="number"
                min="0"
                max={q.marks}
                step="0.5"
                className="input-field !w-20 !py-1 text-sm"
                value={marks[q.questionId] ?? ""}
                onChange={(e) => setMarks({ ...marks, [q.questionId]: e.target.value })}
              />
              <span>out of {q.marks}</span>
            </div>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
        {changed.length > 0 && (
          <button onClick={save} disabled={busy} className="btn-secondary !py-1.5 !px-4 text-sm">
            {busy ? "Saving..." : "Save marks"}
          </button>
        )}
        {!finalized && (
          <button onClick={finalizeNow} disabled={busy || waiting > 0} className="btn-primary !py-1.5 !px-4 text-sm">
            Finalize result
          </button>
        )}
        <p className="text-xs text-slate-500">
          {finalized
            ? "Finalized: the student can see this result."
            : waiting > 0
            ? `Grade the ${waiting} written answer${waiting === 1 ? "" : "s"} first. The student can't see any marks until you finalize.`
            : "The student can't see any marks until you finalize."}
        </p>
      </div>
    </div>
  );
}

export default function AttemptResults() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [sort, setSort] = useState("newest");
  const [openId, setOpenId] = useState(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(() => {
    api
      .get(`/assessments/${id}/attempts`)
      .then((res) => {
        setData(res.data);
        setVersion((v) => v + 1);
      })
      .catch((err) => toast.error(err.friendlyMessage || "Could not load results."));
  }, [id]);
  useEffect(load, [load]);

  const rows = useMemo(() => (data ? [...data.attempts].sort(SORTS[sort]) : []), [data, sort]);

  async function downloadCsv() {
    try {
      const res = await api.get(`/assessments/${id}/attempts.csv`, { responseType: "blob" });
      saveBlob(res.data, `${slugifyFilename(data.assessment.topic)}-results.csv`);
    } catch (err) {
      toast.error(await blobErrorMessage(err, "Download failed."));
    }
  }

  async function setFinal(a, finalize) {
    if (!finalize && !window.confirm(`Take ${a.respondentName}'s published result back? They won't be able to see it until you finalize again.`)) return;
    try {
      await api.post(`/assessments/${id}/attempts/${a._id}/${finalize ? "finalize" : "unfinalize"}`);
      toast.success(finalize ? "Result finalized." : "Result withdrawn.");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "That didn't work.");
    }
  }

  async function finalizeAll() {
    try {
      const res = await api.post(`/assessments/${id}/attempts/finalize-all`);
      const { finalized, needGrading } = res.data;
      toast.success(
        `${finalized} result${finalized === 1 ? "" : "s"} finalized.` +
          (needGrading ? ` ${needGrading} still need${needGrading === 1 ? "s" : ""} grading.` : "")
      );
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not finalize.");
    }
  }

  async function remove(a) {
    if (!window.confirm(`Delete ${a.respondentName}'s attempt? This can't be undone.`)) return;
    try {
      await api.delete(`/assessments/${id}/attempts/${a._id}`);
      if (openId === a._id) setOpenId(null);
      toast.success("Attempt deleted.");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Delete failed.");
    }
  }

  if (!data) return <Loader label="Loading results..." />;
  const { stats, assessment } = data;
  // fully marked, not yet published
  const ready = data.attempts.filter((a) => !a.finalized && a.pendingCount === 0).length;

  return (
    <div className="mx-auto max-w-5xl px-6 py-14">
      <button onClick={() => navigate(-1)} className="text-xs text-slate-400 hover:underline">&larr; Back</button>
      <div className="mb-6 mt-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="section-title">{assessment.topic}</h1>
          <p className="text-sm text-slate-500">Results · {assessment.totalMarks} marks in total</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ready > 0 && (
            <button onClick={finalizeAll} className="btn-primary text-sm">
              Finalize all ready ({ready})
            </button>
          )}
          <button onClick={downloadCsv} disabled={stats.count === 0} className="btn-secondary text-sm">
            Download CSV
          </button>
        </div>
      </div>
      <p className="-mt-3 mb-6 text-xs text-slate-500">
        Students see no marks after submitting. Check each paper, change marks if you need to, then finalize it to publish the result.
      </p>

      <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-6">
        <Stat label="Attempts" value={stats.count} />
        <Stat label="Average" value={`${stats.average}`} />
        <Stat label="Average %" value={`${stats.averagePercentage}%`} />
        <Stat label="Highest / lowest" value={`${stats.highest} / ${stats.lowest}`} />
        <Stat label="Need grading" value={stats.awaitingReview} />
        <Stat label="To finalize" value={stats.awaitingFinalization} />
      </div>

      <QuestionAnalytics assessmentId={id} refreshKey={version} />

      {rows.length === 0 ? (
        <ThreeDCard className="p-10 text-center text-slate-500">No one has submitted yet.</ThreeDCard>
      ) : (
        <ThreeDCard className="overflow-hidden p-0">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3 text-xs text-slate-500">
            Sort by
            <select className="input-field !w-auto !py-1 text-xs" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Newest</option>
              <option value="score">Highest score</option>
              <option value="name">Name</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-white/60 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Score</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Time</th>
                  <th className="px-5 py-3">Tab switches</th>
                  <th className="px-5 py-3">Submitted</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <Fragment key={a._id}>
                    <tr className="border-b border-slate-50">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-700">{a.respondentName}</p>
                        <p className="text-xs text-slate-400">{a.respondentEmail}</p>
                      </td>
                      <td className="px-5 py-3 font-semibold text-slate-800">
                        {a.score} / {a.totalMarks} <span className="text-xs font-normal text-slate-400">({a.percentage}%)</span>
                      </td>
                      <td className="px-5 py-3">
                        {a.pendingCount > 0 ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                            {a.pendingCount} to grade
                          </span>
                        ) : a.finalized ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Final</span>
                        ) : (
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">Ready to finalize</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-slate-500">{fmtTime(a.durationSeconds)}</td>
                      <td className="px-5 py-3">
                        {a.tabSwitches === null || a.tabSwitches === undefined ? (
                          <span className="text-xs text-slate-300">-</span>
                        ) : (
                          <span
                            title={a.awaySeconds ? `Away for about ${fmtTime(a.awaySeconds)}` : ""}
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${a.tabSwitches >= 5 ? "bg-rose-50 text-rose-600" : a.tabSwitches > 0 ? "bg-amber-50 text-amber-700" : "text-slate-400"}`}
                          >
                            {a.tabSwitches}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-400">{new Date(a.submittedAt).toLocaleString()}</td>
                      <td className="px-5 py-3"><div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
                        <button onClick={() => setOpenId(openId === a._id ? null : a._id)} className="text-xs font-semibold text-brand-600 hover:underline">
                          {openId === a._id ? "Hide" : "Review"}
                        </button>
                        {a.pendingCount === 0 && !a.finalized && (
                          <button onClick={() => setFinal(a, true)} className="text-xs font-semibold text-emerald-600 hover:underline">
                            Finalize
                          </button>
                        )}
                        {a.finalized && (
                          <button onClick={() => setFinal(a, false)} className="text-xs font-semibold text-amber-600 hover:underline">
                            Withdraw
                          </button>
                        )}
                        <MarksheetButtons
                          small
                          
                          pdfUrl={`/assessments/${id}/attempts/${a._id}/marksheet.pdf`}
                          emailUrl={a.finalized && a.respondentEmail ? `/assessments/${id}/attempts/${a._id}/marksheet/email` : undefined}
                          filename={`marksheet-${slugifyFilename(a.respondentName)}.pdf`}
                        />
                        <button onClick={() => remove(a)} className="text-xs font-semibold text-rose-500 hover:underline">
                          Delete
                        </button>
                      </div>
                      </td>
                    </tr>
                    {openId === a._id && (
                      <tr>
                        <td colSpan={7} className="p-0">
                          <AttemptDetail assessmentId={id} attemptId={a._id} onChanged={load} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </ThreeDCard>
      )}
    </div>
  );
}
