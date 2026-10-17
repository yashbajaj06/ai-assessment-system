import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ThreeDCard from "../components/ThreeDCard";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";
import AttemptResult from "../components/AttemptResult";
import { extractSlug, parseReceipt } from "../utils/shareLink";

const FEATURES = [
  { title: "AI Question Generation", desc: "Describe the paper as sections - MCQ, multi-correct MCQ, error-finding, coding - each with its own question count and marks." },
  { title: "Build Your Own", desc: "Already have questions? Enter them and get the same polished PDF/DOCX output." },
  { title: "Answer Key Toggle", desc: "Export with or without correct answers and explanations." },
  { title: "Randomized Versions", desc: "Generate 2-3 shuffled versions of the same paper to reduce copying." },
  { title: "Shareable Attempt Link", desc: "Let students attempt online with auto-scoring for MCQs." },
  { title: "Admin Oversight", desc: "Moderate questions, manage users, and track usage from one dashboard." },
];

function formatWhen(iso) {
  return iso ? new Date(iso).toLocaleString() : "";
}

// What the student is told about the paper before they start it.
function StatusNote({ info }) {
  if (info.status === "not_started") {
    return <p className="mt-3 text-sm font-medium text-amber-700">Not open yet. It opens on {formatWhen(info.schedule?.startsAt)}.</p>;
  }
  if (info.status === "closed") {
    return <p className="mt-3 text-sm font-medium text-rose-600">This assessment closed on {formatWhen(info.schedule?.endsAt)}.</p>;
  }
  return null;
}

// "Take an assessment": paste the teacher's link or code, check the details, start.
function TakeAssessment() {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [found, setFound] = useState(null); // { slug, info }

  async function lookUp(e) {
    e.preventDefault();
    setError("");
    setFound(null);

    const slug = extractSlug(value);
    if (!slug) {
      setError(
        parseReceipt(value)
          ? "That's a result receipt code. Use the \"Check my result\" tab for it."
          : "That doesn't look like an assessment link or code. Paste the link your teacher sent you."
      );
      return;
    }

    setBusy(true);
    try {
      const res = await api.get(`/assessments/shared/${slug}/info`);
      setFound({ slug, info: res.data });
    } catch (err) {
      setError(err.response?.status === 404 ? "This link is invalid or no longer active." : err.friendlyMessage);
    } finally {
      setBusy(false);
    }
  }

  const info = found?.info;
  const canStart = info && info.status === "open";

  return (
    <>
      <p className="mt-1 text-sm text-slate-500">
        Paste the link or code your teacher shared. You don't need an account to take it.
      </p>

      <form onSubmit={lookUp} className="mt-5 flex flex-col gap-3 sm:flex-row">
        <input
          className="input-field flex-1"
          placeholder="Paste assessment link or code"
          aria-label="Assessment link or code"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
            setFound(null);
          }}
          autoComplete="off"
          spellCheck={false}
        />
        <button className="btn-primary sm:w-40" disabled={busy || !value.trim()}>
          {busy ? "Checking..." : "Find assessment"}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-rose-600">
          {error}
        </p>
      )}

      {info && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-white/70 p-4">
          <h3 className="text-lg font-bold text-slate-800">{info.topic}</h3>
          <p className="mt-1 text-sm text-slate-500">
            {info.totalQuestions} questions · {info.totalMarks} marks ·{" "}
            {info.totalDurationMinutes > 0 ? `${info.totalDurationMinutes} minutes` : "no time limit"}
          </p>
          <ul className="mt-2 list-disc pl-5 text-xs text-slate-500">
            {info.requiresAccessCode && <li>You'll need the access code from your teacher.</li>}
            {info.oneAttemptPerEmail && <li>One attempt per email, so use the right address.</li>}
            {info.negativeMarking?.enabled && <li>Negative marking: {info.negativeMarking.value} off for each wrong answer.</li>}
            <li>You won't see marks after submitting. Your teacher publishes the result later.</li>
          </ul>
          <StatusNote info={info} />
          <button
            type="button"
            className="btn-primary mt-4"
            disabled={!canStart}
            onClick={() => navigate(`/attempt/${found.slug}`)}
          >
            Start assessment
          </button>
        </div>
      )}
    </>
  );
}

// "Check my result": the receipt code from the submit screen opens the result
// once the teacher has finalized it, and says "not yet" until then.
function CheckResult() {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [out, setOut] = useState(null); // { slug, data }

  async function check(e) {
    e.preventDefault();
    setError("");
    setOut(null);

    const receipt = parseReceipt(value);
    if (!receipt) {
      setError("That isn't a receipt code. It looks like abc123xyz9.AbCdEfGhIjKlMnOp and was shown after you submitted.");
      return;
    }

    setBusy(true);
    try {
      const res = await api.get(`/assessments/shared/${receipt.slug}/result/${receipt.receiptId}`);
      setOut({ slug: receipt.slug, data: res.data });
    } catch (err) {
      setError(err.response?.status === 404 ? "No submission found for that receipt code." : err.friendlyMessage);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mt-1 text-sm text-slate-500">
        Paste the receipt code you got when you submitted. Your marks show up here after your teacher publishes the result.
      </p>

      <form onSubmit={check} className="mt-5 flex flex-col gap-3 sm:flex-row">
        <input
          className="input-field flex-1"
          placeholder="Paste your receipt code"
          aria-label="Receipt code"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
            setOut(null);
          }}
          autoComplete="off"
          spellCheck={false}
        />
        <button className="btn-primary sm:w-40" disabled={busy || !value.trim()}>
          {busy ? "Checking..." : "Check result"}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-rose-600">
          {error}
        </p>
      )}

      {out?.data.status === "pending" && (
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h3 className="font-bold text-slate-800">{out.data.topic}</h3>
          <p className="mt-1 text-sm text-amber-800">{out.data.message}</p>
          <p className="mt-1 text-xs text-amber-700">Submitted {formatWhen(out.data.submittedAt)}</p>
        </div>
      )}

      {out?.data.status === "final" && (
        <div className="mt-5">
          <h3 className="mb-3 text-lg font-bold text-slate-800">{out.data.topic}</h3>
          <AttemptResult result={out.data} slug={out.slug} />
        </div>
      )}
    </>
  );
}

function StudentPanel() {
  const { user } = useAuth();
  const [tab, setTab] = useState("take");
  const tabClass = (name) =>
    `rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
      tab === name ? "bg-brand-600 text-white" : "bg-white/70 text-slate-600 hover:bg-white"
    }`;

  return (
    <div className="mx-auto mt-14 max-w-2xl">
      <ThreeDCard className="p-6 sm:p-8">
        <span className="mb-3 inline-block rounded-full bg-brand-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-brand-700">
          Student panel
        </span>
        <h2 className="text-2xl font-extrabold text-slate-800">
          {tab === "take" ? "Got an assessment link? Start here." : "Already submitted? Check your result."}
        </h2>

        <div className="mt-4 flex gap-2" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "take"} className={tabClass("take")} onClick={() => setTab("take")}>
            Take an assessment
          </button>
          <button type="button" role="tab" aria-selected={tab === "result"} className={tabClass("result")} onClick={() => setTab("result")}>
            Check my result
          </button>
        </div>

        {tab === "take" ? <TakeAssessment /> : <CheckResult />}

        <p className="mt-5 text-xs text-slate-400">
          {user ? (
            <>
              Your attempts and published marks are in <Link to="/my-attempts" className="font-semibold text-brand-600">My attempts</Link>.
            </>
          ) : (
            <>
              <Link to="/login" className="font-semibold text-brand-600">Log in</Link> to keep all your attempts and marks in one place.
            </>
          )}
        </p>
      </ThreeDCard>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="mx-auto max-w-7xl px-6 py-16">
      <div className="mx-auto max-w-3xl text-center">
        <span className="mb-4 inline-block rounded-full bg-brand-100 px-4 py-1 text-xs font-bold uppercase tracking-wide text-brand-700">
          Full-stack AI project
        </span>
        <h1 className="section-title text-4xl sm:text-5xl">
          Generate exam-ready question papers in <span className="text-brand-600">seconds</span>
        </h1>
        <p className="mt-4 text-lg text-slate-500">
          Tell it the topic and break the paper into sections — MCQ, multi-correct MCQ, error-finding, coding — each with its own count and marks.
          Get a clean PDF and DOCX back — or bring your own questions and format them the same way.
        </p>
        <div className="mt-8 flex items-center justify-center gap-4">
          <Link to="/generate" className="btn-primary !px-7 !py-3 text-base">Generate for me</Link>
          <Link to="/build" className="btn-secondary !px-7 !py-3 text-base">Build my own</Link>
        </div>
      </div>

      <StudentPanel />

      <div className="mt-20 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <ThreeDCard key={f.title} className="p-6">
            <h3 className="mb-1 font-bold text-slate-800">{f.title}</h3>
            <p className="text-sm text-slate-500">{f.desc}</p>
          </ThreeDCard>
        ))}
      </div>
    </div>
  );
}
