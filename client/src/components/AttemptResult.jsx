import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import ThreeDCard from "./ThreeDCard";
import { useAuth } from "../context/AuthContext";
import MarksheetButtons from "./MarksheetButtons";
import CodeBlock from "./CodeBlock";

const STATUS = {
  correct: { label: "Correct", cls: "bg-emerald-50 text-emerald-700" },
  wrong: { label: "Wrong", cls: "bg-rose-50 text-rose-600" },
  unanswered: { label: "Not answered", cls: "bg-slate-100 text-slate-500" },
  pending: { label: "Awaiting review", cls: "bg-amber-50 text-amber-700" },
  graded: { label: "Graded", cls: "bg-sky-50 text-sky-700" },
};

export function marksText(awarded, marks) {
  if (awarded === null || awarded === undefined) return `? / ${marks}`;
  return `${awarded} / ${marks}`;
}


export function ReviewList({ review }) {
  return (
        <div className="mt-8 space-y-3">
          <h2 className="text-lg font-bold text-slate-800">Your answers</h2>
          {review.map((r) => {
            const st = STATUS[r.status] || STATUS.unanswered;
            return (
              <ThreeDCard key={r.questionId} className="p-5">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <p className="font-medium text-slate-800">{r.number}. {r.text}</p>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
                </div>
                <p className="text-xs text-slate-400">
                  {marksText(r.awarded, r.marks)} marks
                  {r.codeRun && ` · ${r.codeRun.passed} of ${r.codeRun.total} tests passed`}
                </p>
                {r.type === "coding" && r.yourAnswer ? (
                  <div className="mt-2 text-sm text-slate-600">
                    <p className="mb-1 font-semibold text-slate-700">Your answer:</p>
                    <CodeBlock code={r.yourAnswer} language={r.language} />
                  </div>
                ) : (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                    <span className="font-semibold text-slate-700">Your answer: </span>
                    {r.yourAnswer || <em className="text-slate-400">none</em>}
                  </p>
                )}
                {r.correctAnswer && r.status !== "correct" && (
                  <p className="mt-1 whitespace-pre-wrap text-sm text-emerald-700">
                    <span className="font-semibold">{r.auto ? "Correct answer: " : "Model answer: "}</span>
                    {r.correctAnswer}
                  </p>
                )}
                {r.explanation && <p className="mt-1 text-xs text-slate-500">{r.explanation}</p>}
                {r.feedback && (
                  <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                    <span className="font-semibold">Teacher's comment: </span>
                    {r.feedback}
                  </p>
                )}
              </ThreeDCard>
            );
          })}
        </div>
  );
}

// What a student sees right after submitting: no marks at all. The teacher
// reviews the paper first and publishes the result later.
export function SubmittedNotice({ result }) {
  const { user } = useAuth();

  async function copy() {
    try {
      await navigator.clipboard.writeText(result.receipt);
      toast.success("Receipt code copied.");
    } catch {
      toast.error("Couldn't copy. Select the code and copy it by hand.");
    }
  }

  return (
    <ThreeDCard className="p-8 text-center">
      <p className="text-4xl">&#10003;</p>
      <h2 className="mt-2 text-2xl font-extrabold text-slate-800">Submitted</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
        {result.message || "Your answers have been submitted."} You can't see your marks yet. They appear once your teacher has checked
        your paper and published the result.
      </p>

      {result.receipt && (
        <div className="mx-auto mt-6 max-w-md rounded-xl border border-slate-200 bg-white/70 p-4 text-left">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Your receipt code</p>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{result.receipt}</code>
            <button type="button" onClick={copy} className="btn-secondary !py-1.5 !px-3 text-xs">Copy</button>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Keep this code. Later, open the Home page, choose <strong>Check my result</strong> in the Student panel and paste it.
          </p>
        </div>
      )}

      <p className="mt-5 text-xs text-slate-400">
        {user ? (
          <>It will also show up in <Link to="/my-attempts" className="font-semibold text-brand-600">My attempts</Link>.</>
        ) : (
          <>You can close this page. Your answers are with your teacher.</>
        )}
      </p>
      <Link to="/" className="btn-secondary mt-5 inline-block">Back to home</Link>
    </ThreeDCard>
  );
}

// A student's published result: score out of total, percentage, and (when the
// teacher allows it) each question with the right answer.
export default function AttemptResult({ result, slug }) {
  return (
    <>
      <ThreeDCard className="p-8 text-center">
        <p className="text-sm text-slate-500">You scored</p>
        <p className="text-5xl font-extrabold text-brand-600">
          {result.score}
          <span className="text-2xl font-semibold text-slate-400"> / {result.totalMarks}</span>
        </p>
        <p className="mt-1 text-lg font-semibold text-slate-700">{result.percentage}%</p>
        {result.pendingCount > 0 && (
          <p className="mx-auto mt-4 max-w-md rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
            {result.pendingCount} written answer{result.pendingCount === 1 ? " is" : "s are"} waiting for your teacher
            ({result.pendingMarks} marks). Your score will go up once they are graded.
          </p>
        )}
        {result.remark && (
          <p className="mx-auto mt-4 max-w-md whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-left text-sm text-slate-700">
            <span className="font-semibold">Teacher's remark: </span>
            {result.remark}
          </p>
        )}
        {result.negativeMarking?.enabled && (
          <p className="mt-3 text-xs text-slate-400">Negative marking applied: -{result.negativeMarking.value} per wrong answer.</p>
        )}
        {result.marksheetToken && (
          <div className="mt-6">
            <MarksheetButtons
              pdfUrl={`/assessments/shared/${slug}/marksheet.pdf`}
              pdfParams={{ token: result.marksheetToken }}
              emailUrl={`/assessments/shared/${slug}/marksheet/email`}
              emailBody={{ token: result.marksheetToken }}
            />
            {result.marksheetEmailed && (
              <p className="mt-2 text-xs text-slate-400">A copy is also being emailed to the address you gave.</p>
            )}
          </div>
        )}
        {result.leaderboardEnabled && (
          <Link to={`/attempt/${slug}/leaderboard`} className="btn-secondary mt-6 inline-block">
            See leaderboard
          </Link>
        )}
      </ThreeDCard>

      {result.review ? (
        <ReviewList review={result.review} />
      ) : (
        <p className="mt-6 text-center text-sm text-slate-400">Your teacher has chosen not to show the answers.</p>
      )}
    </>
  );
}
