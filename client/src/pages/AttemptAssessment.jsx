import { useEffect, useRef, useState, useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";
import { SubmittedNotice } from "../components/AttemptResult";
import { useAuth } from "../context/AuthContext";
import { loginPath } from "../utils/redirect";
import { getToken } from "../utils/session";
import CodeRunPanel from "../components/CodeRunPanel";
import CodeEditor from "../components/CodeEditor";
import { DEFAULT_LANGUAGE, languageLabel } from "../utils/codeLanguages";

function formatTime(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, "0");
  const s = Math.floor(totalSeconds % 60).toString().padStart(2, "0");
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
}

// One short line in the top bar: whether the answers are safely on the server.
function SaveStatus({ state }) {
  const time = state.at ? new Date(state.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  if (state.status === "saving") return <span className="text-slate-400"> · Saving...</span>;
  if (state.status === "saved") return <span className="text-emerald-600"> · Saved {time}</span>;
  if (state.status === "error") return <span className="text-amber-600"> · Not saved, retrying</span>;
  return null;
}

// A refresh shouldn't lose answers or the running clock, so progress is kept
// in this tab's sessionStorage. The server still owns the real deadline.
const saveKey = (slug) => `attempt:${slug}`;
function loadSaved(slug) {
  try {
    return JSON.parse(sessionStorage.getItem(saveKey(slug)) || "null");
  } catch {
    return null;
  }
}
function writeSaved(slug, value) {
  try {
    if (value) sessionStorage.setItem(saveKey(slug), JSON.stringify({ ...value, savedAt: Date.now() }));
    else sessionStorage.removeItem(saveKey(slug));
  } catch {
    /* storage unavailable - the attempt still works, just can't be resumed */
  }
}

// One coding question: the instructions, the code editor, and the Run buttons.
function CodingAnswer({ q, slug, code, language, onCode, onLanguage, getToken, runLanguages }) {
  const canRun = runLanguages.includes(language);
  const hasExamples = q.autoRun && q.sampleTests.length > 0;
  return (
    <div>
      <div className="mb-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        <p className="mb-1 font-semibold text-slate-700">Write your solution in any language.</p>
        {q.autoRun ? (
          <p>
            Pick your language below. Your program reads its input from standard input (in JavaScript it is also in the variable <code>input</code>) and prints
            its answer. It is marked by running it on several tests, some hidden. Use <b>Run</b> to try it first and see any errors.
          </p>
        ) : (
          <p>Pick your language below. Use <b>Run</b> to try your code and see any errors. It is checked after you submit.</p>
        )}
        {q.sampleTests.length > 0 && (
          <div className="mt-2 space-y-1 font-mono">
            {q.sampleTests.map((t, ti) => (
              <p key={ti} className="whitespace-pre-wrap">
                Example {ti + 1}: input <b>{t.input || "(empty)"}</b> &rarr; output <b>{t.expectedOutput}</b>
              </p>
            ))}
          </div>
        )}
      </div>
      <CodeEditor value={code} onChange={onCode} language={language} onLanguageChange={onLanguage} runLanguages={runLanguages} />
      {canRun ? (
        <CodeRunPanel slug={slug} questionId={q._id} getToken={getToken} code={code} language={language} hasExamples={hasExamples} />
      ) : (
        <p className="mt-2 text-xs text-amber-700">
          {languageLabel(language)} can't be run here. {runLanguages.length > 0 ? "Pick another language to run your code, or submit and it will be checked afterwards." : "Submit and it will be checked afterwards."}
        </p>
      )}
    </div>
  );
}

export default function AttemptAssessment() {
  const { slug } = useParams();
  const { user } = useAuth();
  const [info, setInfo] = useState(null);
  const [assessment, setAssessment] = useState(null);
  const [gate, setGate] = useState({ name: "", email: "", code: "" });
  const [gateBusy, setGateBusy] = useState(false);
  const [answers, setAnswers] = useState({});
  const [languages, setLanguages] = useState({}); // questionId -> language chosen in the code editor
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(null);
  // Auto-save to the server: idle | saving | saved | error
  const [saveState, setSaveState] = useState({ status: "idle", at: null });

  const tokenRef = useRef(null);
  const deadlineRef = useRef(null);
  const answersRef = useRef(answers);
  const languagesRef = useRef(languages);
  const gateRef = useRef(gate);
  const submittingRef = useRef(false);
  // Tab-switch tracking: how many times the student left the page, and for how long.
  const awayRef = useRef({ count: 0, seconds: 0, since: null });
  const trackRef = useRef(false);
  const lastSentRef = useRef(null); // what the server last accepted, so unchanged answers aren't sent again
  const saveBusyRef = useRef(false);
  const stoppedRef = useRef(false); // the attempt is over (submitted or out of time) - stop saving
  answersRef.current = answers;
  languagesRef.current = languages;
  gateRef.current = gate;

  const begin = useCallback(
    async (form, resumeToken, local) => {
      const res = await api.post(`/assessments/shared/${slug}/start`, {
        respondentEmail: form.email,
        code: form.code,
        resumeToken,
      });
      tokenRef.current = res.data.attemptToken;
      deadlineRef.current = res.data.secondsLeft === null ? null : Date.now() + res.data.secondsLeft * 1000;
      setSecondsLeft(res.data.secondsLeft);

      // Answers saved on the server (a refresh, or logging in on another
      // device) and answers kept in this tab: whichever was saved last wins.
      const draft = res.data.draft;
      let restored = local && local.answers ? local.answers : {};
      let restoredLanguages = local && local.languages ? local.languages : {};
      let away = local && local.away;
      lastSentRef.current = null;
      if (draft && (!local || (local.savedAt || 0) < draft.savedAt)) {
        restored = draft.answers || {};
        restoredLanguages = draft.languages || {};
        away = { count: draft.tabSwitches || 0, seconds: draft.awaySeconds || 0 };
        lastSentRef.current = JSON.stringify({ a: restored, l: restoredLanguages, c: away.count, s: away.seconds });
        if (!local && Object.keys(restored).length > 0) toast.success("Your saved answers were restored.");
      }
      if (away) awayRef.current = { count: away.count || 0, seconds: away.seconds || 0, since: null };
      stoppedRef.current = false;
      setAnswers(restored);
      setLanguages(restoredLanguages);
      trackRef.current = !!res.data.assessment.trackTabSwitches;
      setAssessment(res.data.assessment);
    },
    [slug]
  );

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/assessments/shared/${slug}/info`)
      .then(async (res) => {
        if (cancelled) return;
        setInfo(res.data);
        const saved = loadSaved(slug);
        if (!saved || !saved.token) return;
        // Pick the attempt back up where it was left.
        try {
          setGate(saved.gate || { name: "", email: "", code: "" });
          await begin(saved.gate || { email: "", code: "" }, saved.token, saved);
        } catch {
          writeSaved(slug, null);
        }
      })
      .catch((err) => toast.error(err.friendlyMessage || "This link is invalid or expired."));
    return () => {
      cancelled = true;
    };
  }, [slug, begin]);

  // A logged-in student doesn't have to type their details again.
  useEffect(() => {
    if (!user) return;
    setGate((g) => ({ ...g, name: g.name || user.name || "", email: g.email || user.email || "" }));
  }, [user]);

  // Keep progress in the tab while the student works.
  useEffect(() => {
    if (!assessment || result || !tokenRef.current) return;
    writeSaved(slug, {
      token: tokenRef.current,
      gate,
      answers,
      languages,
      away: { count: awayRef.current.count, seconds: awayRef.current.seconds },
    });
  }, [slug, assessment, result, answers, languages, gate]);

  // Count each time the student leaves this tab, and how long they were gone.
  useEffect(() => {
    if (!assessment || result) return;
    const onChange = () => {
      const a = awayRef.current;
      if (document.hidden) {
        a.count += 1;
        a.since = Date.now();
      } else if (a.since) {
        a.seconds += Math.round((Date.now() - a.since) / 1000);
        a.since = null;
      }
      // keep the saved copy current even if they never touch an answer
      writeSaved(slug, {
        token: tokenRef.current,
        gate: gateRef.current,
        answers: answersRef.current,
        languages: languagesRef.current,
        away: { count: a.count, seconds: a.seconds },
      });
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [slug, assessment, result]);

  // ---------- auto-save to the server ----------
  // Sends the answers (and the tab-switch counters) whenever they changed.
  // `keepalive` is for the moment the page is being hidden or closed.
  const saveDraft = useCallback(
    async ({ keepalive = false } = {}) => {
      if (!tokenRef.current || stoppedRef.current || submittingRef.current) return;
      const a = awayRef.current;
      const langs = languagesRef.current;
      const payloadAnswers = Object.entries(answersRef.current)
        .filter(([, v]) => typeof v === "string" && v !== "")
        .map(([questionId, answer]) => ({ questionId, answer, ...(langs[questionId] ? { language: langs[questionId] } : {}) }));
      const fingerprint = JSON.stringify({
        a: Object.fromEntries(payloadAnswers.map((x) => [x.questionId, x.answer])),
        l: Object.fromEntries(payloadAnswers.filter((x) => x.language).map((x) => [x.questionId, x.language])),
        c: a.count,
        s: a.seconds,
      });
      if (fingerprint === lastSentRef.current) return;
      if (payloadAnswers.length === 0 && a.count === 0 && lastSentRef.current === null) return; // nothing worth saving yet

      const body = {
        attemptToken: tokenRef.current,
        answers: payloadAnswers,
        tabSwitches: trackRef.current ? a.count : undefined,
        awaySeconds: trackRef.current ? a.seconds : undefined,
      };

      if (keepalive) {
        // axios can't outlive the page; fetch with keepalive can.
        try {
          const headers = { "Content-Type": "application/json" };
          const token = getToken();
          if (token) headers.Authorization = `Bearer ${token}`;
          fetch(`${api.defaults.baseURL}/assessments/shared/${slug}/draft`, { method: "PUT", keepalive: true, headers, body: JSON.stringify(body) });
        } catch {
          /* best effort */
        }
        return;
      }

      if (saveBusyRef.current) return;
      saveBusyRef.current = true;
      setSaveState((st) => ({ ...st, status: "saving" }));
      try {
        const res = await api.put(`/assessments/shared/${slug}/draft`, body);
        lastSentRef.current = fingerprint;
        setSaveState({ status: "saved", at: res.data.savedAt });
      } catch (err) {
        const status = err.response?.status;
        if (status === 429) setSaveState((st) => ({ ...st, status: "idle" })); // too soon; the next tick retries
        else if (status === 403 || status === 409 || status === 400) {
          stoppedRef.current = true; // the attempt has ended
          setSaveState((st) => ({ ...st, status: "idle" }));
        } else setSaveState((st) => ({ ...st, status: "error" }));
      } finally {
        saveBusyRef.current = false;
      }
    },
    [slug]
  );

  // A few seconds after the last change, and at least every 15 seconds.
  useEffect(() => {
    if (!assessment || result) return;
    const soon = setTimeout(() => saveDraft(), 3000);
    return () => clearTimeout(soon);
  }, [assessment, result, answers, languages, saveDraft]);

  useEffect(() => {
    if (!assessment || result) return;
    const every = setInterval(() => saveDraft(), 15000);
    const flush = () => saveDraft({ keepalive: true });
    const onVisibility = () => document.hidden && flush();
    const onOnline = () => saveDraft();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", onOnline);
    };
  }, [assessment, result, saveDraft]);

  async function startAttempt(e) {
    e.preventDefault();
    setGateBusy(true);
    try {
      await begin(gate, undefined, null);
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not start the assessment.");
    } finally {
      setGateBusy(false);
    }
  }

  const submit = useCallback(
    async (auto = false) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setBusy(true);
      try {
        const res = await api.post(`/assessments/shared/${slug}/submit`, {
          respondentName: gateRef.current.name || "Anonymous",
          respondentEmail: gateRef.current.email,
          code: gateRef.current.code,
          attemptToken: tokenRef.current,
          tabSwitches: trackRef.current ? awayRef.current.count : undefined,
          awaySeconds: trackRef.current ? awayRef.current.seconds : undefined,
          answers: Object.entries(answersRef.current).map(([questionId, answer]) => ({
            questionId,
            answer,
            ...(languagesRef.current[questionId] ? { language: languagesRef.current[questionId] } : {}),
          })),
        });
        writeSaved(slug, null);
        stoppedRef.current = true;
        setResult(res.data);
        toast.success(auto ? "Time's up - submitted automatically." : "Submitted!");
      } catch (err) {
        submittingRef.current = false;
        const status = err.response?.status;
        if (status === 403 || status === 409 || status === 400) writeSaved(slug, null);
        toast.error(err.friendlyMessage || "Submission failed.");
      } finally {
        setBusy(false);
      }
    },
    [slug]
  );

  // The countdown is computed from a fixed deadline, so a background tab or a
  // slow timer can't make it drift.
  useEffect(() => {
    if (deadlineRef.current === null || result || !assessment) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) submit(true);
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [assessment, result, submit]);

  if (!info) return <Loader label="Loading assessment..." />;

  // ---------- Phase 1: gate screen ----------
  if (!assessment) {
    const closed = info.status === "closed";
    const notStarted = info.status === "not_started";

    return (
      <div className="mx-auto max-w-md px-6 py-20">
        <ThreeDCard flat className="p-8">
          <h1 className="section-title mb-1 text-center">{info.topic}</h1>
          <p className="mb-2 text-center text-sm text-slate-500">
            {info.totalQuestions} questions · {info.totalMarks} marks
            {info.totalDurationMinutes ? ` · ${info.totalDurationMinutes} min` : ""}
          </p>
          {info.negativeMarking?.enabled && (
            <p className="mb-4 text-center text-xs text-amber-700">
              Negative marking: -{info.negativeMarking.value} for each wrong answer. Unanswered questions lose nothing.
            </p>
          )}
          {info.trackTabSwitches && (
            <p className="mb-4 text-center text-xs text-slate-400">
              Leaving this tab during the attempt is counted and shown to your teacher.
            </p>
          )}
          {info.totalDurationMinutes > 0 && (
            <p className="mb-4 text-center text-xs text-slate-400">The timer starts as soon as you press Start.</p>
          )}

          {notStarted && (
            <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-center text-sm text-amber-700">
              This assessment opens at {new Date(info.schedule.startsAt).toLocaleString()}.
            </p>
          )}
          {closed && (
            <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-center text-sm text-rose-600">
              This assessment closed at {new Date(info.schedule.endsAt).toLocaleString()}.
            </p>
          )}

          {info.batchOnly && !user && (
            <div className="mb-4 rounded-lg bg-brand-50 px-3 py-3 text-center text-sm text-brand-700">
              This assessment is for a batch. <Link to={loginPath(`/attempt/${slug}`)} className="font-semibold underline">Log in with your candidate account</Link> to start.
            </div>
          )}

          {!closed && !notStarted && !(info.batchOnly && !user) && (
            <form onSubmit={startAttempt} className="space-y-3">
              {user ? (
                <p className="text-center text-xs text-slate-500">
                  Logged in as {user.email}. This attempt will be saved to <Link to="/my-attempts" className="font-semibold text-brand-600">your account</Link>.
                </p>
              ) : (
                <p className="text-center text-xs text-slate-400">
                  <Link to={loginPath(`/attempt/${slug}`)} className="font-semibold text-brand-600">Log in</Link> to keep your attempts and marks in one place.
                </p>
              )}
              <input
                placeholder="Your name"
                className="input-field"
                value={gate.name}
                onChange={(e) => setGate({ ...gate, name: e.target.value })}
              />
              <input
                type="email"
                required={info.oneAttemptPerEmail}
                placeholder={info.oneAttemptPerEmail ? "Your email (required)" : "Your email (optional)"}
                className="input-field"
                value={gate.email}
                onChange={(e) => setGate({ ...gate, email: e.target.value })}
              />
              {info.requiresAccessCode && (
                <input
                  required
                  placeholder="Access code"
                  className="input-field"
                  value={gate.code}
                  onChange={(e) => setGate({ ...gate, code: e.target.value })}
                />
              )}
              <button disabled={gateBusy} className="btn-primary w-full">
                {gateBusy ? "Starting..." : "Start assessment"}
              </button>
            </form>
          )}
          {info.leaderboardEnabled && (
            <Link to={`/attempt/${slug}/leaderboard`} className="mt-4 block text-center text-xs text-slate-400 hover:underline">
              View leaderboard
            </Link>
          )}
        </ThreeDCard>
      </div>
    );
  }

  const lowTime = secondsLeft !== null && secondsLeft <= 60;
  const answeredCount = assessment.questions.filter((q) => (answers[q._id] || "").trim()).length;

  // ---------- Phase 3: submitted (marks stay hidden until the teacher publishes them) ----------
  if (result) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-14">
        <h1 className="section-title mb-6">{assessment.topic}</h1>
        <SubmittedNotice result={result} />
      </div>
    );
  }

  // ---------- Phase 2: the questions ----------
  return (
    <div className="mx-auto max-w-3xl px-6 py-14">
      <div className="sticky top-[6.9rem] z-10 -mx-2 mb-6 shadow-sm md:top-[4.6rem] flex items-center justify-between rounded-xl bg-white/95 px-4 py-3 backdrop-blur">
        <div>
          <h1 className="text-lg font-bold text-slate-800">{assessment.topic}</h1>
          <p className="text-xs text-slate-500">
            {answeredCount}/{assessment.totalQuestions} answered · {assessment.totalMarks} marks
            {assessment.negativeMarking?.enabled ? ` · -${assessment.negativeMarking.value} per wrong answer` : ""}
            <SaveStatus state={saveState} />
          </p>
        </div>
        {secondsLeft !== null && (
          <span className={`rounded-full px-4 py-1.5 text-sm font-bold ${lowTime ? "bg-rose-100 text-rose-600" : "bg-brand-100 text-brand-700"}`}>
            {formatTime(secondsLeft)}
          </span>
        )}
      </div>

      {!user && (
        <p className="-mt-3 mb-4 text-center text-[11px] text-slate-400">
          Your answers are saved as you type, but only this tab can bring them back.{" "}
          <Link to={loginPath(`/attempt/${slug}`)} className="font-semibold text-brand-600">Log in</Link> to continue on another device if this one dies.
        </p>
      )}

      <div className="space-y-4">
        {assessment.questions.map((q, i) => (
          <ThreeDCard flat key={q._id} className="p-5">
            <div className="mb-3 flex items-start justify-between gap-3">
              <p className="font-medium text-slate-800">{i + 1}. {q.text}</p>
              <span className="shrink-0 text-xs text-slate-400">{q.marks} {q.marks === 1 ? "mark" : "marks"}</span>
            </div>
            {q.type === "mcq" ? (
              <div className="space-y-2">
                {q.options.map((opt) => (
                  <label key={opt} className="flex items-center gap-2 text-sm text-slate-600">
                    <input
                      type="radio"
                      name={q._id}
                      value={opt}
                      checked={answers[q._id] === opt}
                      onChange={() => setAnswers({ ...answers, [q._id]: opt })}
                    />
                    {opt}
                  </label>
                ))}
                {answers[q._id] && (
                  <button type="button" className="text-xs text-slate-400 hover:underline" onClick={() => setAnswers({ ...answers, [q._id]: "" })}>
                    Clear answer
                  </button>
                )}
              </div>
            ) : q.type === "msq" ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-400">Select all that apply</p>
                {q.options.map((opt) => {
                  const selected = (answers[q._id] || "").split(",").map((s) => s.trim()).filter(Boolean);
                  return (
                    <label key={opt} className="flex items-center gap-2 text-sm text-slate-600">
                      <input
                        type="checkbox"
                        checked={selected.includes(opt)}
                        onChange={(e) => {
                          const next = e.target.checked ? [...selected, opt] : selected.filter((s) => s !== opt);
                          setAnswers({ ...answers, [q._id]: next.join(", ") });
                        }}
                      />
                      {opt}
                    </label>
                  );
                })}
              </div>
            ) : (
              <>
                {q.type === "coding" ? (
                  <CodingAnswer
                    q={q}
                    slug={slug}
                    code={answers[q._id] || ""}
                    language={languages[q._id] || DEFAULT_LANGUAGE}
                    onCode={(v) => setAnswers((a) => ({ ...a, [q._id]: v }))}
                    onLanguage={(l) => setLanguages((m) => ({ ...m, [q._id]: l }))}
                    getToken={() => tokenRef.current}
                    runLanguages={assessment.runLanguages || []}
                  />
                ) : (
                  <textarea
                    placeholder="Your answer"
                    className="input-field"
                    rows={4}
                    value={answers[q._id] || ""}
                    onChange={(e) => setAnswers({ ...answers, [q._id]: e.target.value })}
                  />
                )}
                <p className="mt-1 text-xs text-slate-400">
                  {q.type === "coding"
                    ? q.autoRun && (assessment.runLanguages || []).includes(languages[q._id] || DEFAULT_LANGUAGE)
                      ? "Marked automatically when you submit."
                      : "Checked after you submit."
                    : "Checked by your teacher after you submit."}
                </p>
              </>
            )}
          </ThreeDCard>
        ))}
      </div>
      <button
        onClick={() => {
          const blank = assessment.totalQuestions - answeredCount;
          if (blank > 0 && !window.confirm(`${blank} question${blank === 1 ? " is" : "s are"} unanswered. Submit anyway?`)) return;
          submit(false);
        }}
        disabled={busy}
        className="btn-primary mt-6 w-full"
      >
        {busy ? "Submitting..." : "Submit assessment"}
      </button>
    </div>
  );
}
