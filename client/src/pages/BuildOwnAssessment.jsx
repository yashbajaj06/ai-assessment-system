import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import QuestionCard from "../components/QuestionCard";
import TestCaseEditor from "../components/TestCaseEditor";
import BrandingFields from "../components/BrandingFields";
import usePlatformSettings from "../hooks/usePlatformSettings";
import { limitMessage, pickCategory } from "../utils/limits";

const CATEGORY_LABELS = { technical: "Technical", "non-technical": "Non-Technical" };

const blankQuestion = () => ({
  text: "",
  type: "mcq",
  options: ["", "", "", ""],
  correctAnswer: "",
  explanation: "",
  difficulty: "moderate",
  marks: 1,
});

export default function BuildOwnAssessment() {
  const [meta, setMeta] = useState({ topic: "", category: "technical", includeAnswerKey: true });
  const [branding, setBranding] = useState({ instituteName: "", examTitle: "", logo: "" });
  const [questions, setQuestions] = useState([blankQuestion()]);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const limits = usePlatformSettings();

  // If an admin has turned off the chosen category, move to an allowed one.
  useEffect(() => {
    setMeta((m) => {
      const next = pickCategory(m.category, limits);
      return next === m.category ? m : { ...m, category: next };
    });
  }, [limits]);

  function updateQuestion(index, updated) {
    setQuestions((qs) => qs.map((q, i) => (i === index ? updated : q)));
  }

  function updateOption(qIndex, optIndex, value) {
    setQuestions((qs) =>
      qs.map((q, i) => {
        if (i !== qIndex) return q;
        const options = [...q.options];
        options[optIndex] = value;
        return { ...q, options };
      })
    );
  }

  function addQuestion() {
    setQuestions((qs) => [...qs, blankQuestion()]);
  }

  function removeQuestion(index) {
    setQuestions((qs) => qs.filter((_, i) => i !== index));
  }

  function moveQuestion(index, dir) {
    setQuestions((qs) => {
      const copy = [...qs];
      const newIndex = index + dir;
      if (newIndex < 0 || newIndex >= copy.length) return copy;
      [copy[index], copy[newIndex]] = [copy[newIndex], copy[index]];
      return copy;
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!meta.topic.trim()) return toast.error("Give your paper a title/topic.");
    if (questions.some((q) => !q.text.trim())) return toast.error("Every question needs text.");
    const limitProblem = limitMessage(limits, { category: meta.category, questionCount: questions.length });
    if (limitProblem) return toast.error(limitProblem);
    setBusy(true);
    try {
      const res = await api.post("/assessments/build-manual", {
        topic: meta.topic,
        category: meta.category,
        includeAnswerKey: meta.includeAnswerKey,
        branding: { instituteName: branding.instituteName, examTitle: branding.examTitle, logo: branding.logo || undefined },
        questions,
      });
      sessionStorage.setItem("aas_preview", JSON.stringify(res.data.assessment));
      toast.success("Assessment built!");
      navigate("/preview");
    } catch (err) {
      toast.error(err.friendlyMessage || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-14">
      <h1 className="section-title mb-2">Build your own</h1>
      <p className="mb-8 text-slate-500">Already have questions? Enter them here and export the same clean paper.</p>

      <ThreeDCard className="mb-6 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <input placeholder="Paper title / topic" className="input-field" value={meta.topic} onChange={(e) => setMeta({ ...meta, topic: e.target.value })} />
          <select className="input-field" value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>
            {limits.allowedCategories.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c] || c}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <input id="ak2" type="checkbox" checked={meta.includeAnswerKey} onChange={(e) => setMeta({ ...meta, includeAnswerKey: e.target.checked })} />
          <label htmlFor="ak2" className="text-sm font-medium text-slate-600">Include answer key</label>
        </div>
        <details className="mt-4 rounded-xl border border-slate-200 bg-white/50 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Branding (optional)</summary>
          <BrandingFields value={branding} onChange={setBranding} />
        </details>
      </ThreeDCard>

      <div className="space-y-5">
        {questions.map((q, i) => (
          <div key={i} className="glass-card !bg-white/80 p-5">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <select className="input-field !w-auto" value={q.type} onChange={(e) => updateQuestion(i, { ...q, type: e.target.value })}>
                <option value="mcq">MCQ (single correct)</option>
                <option value="msq">MCQ (multiple correct)</option>
                <option value="error-finding">Error finding</option>
                <option value="short">Descriptive</option>
                <option value="coding">Coding</option>
              </select>
              <select className="input-field !w-auto" value={q.difficulty} onChange={(e) => updateQuestion(i, { ...q, difficulty: e.target.value })}>
                <option value="easy">Easy</option>
                <option value="moderate">Moderate</option>
                <option value="hard">Hard</option>
              </select>
              <input type="number" min="1" className="input-field !w-24" value={q.marks} onChange={(e) => updateQuestion(i, { ...q, marks: Number(e.target.value) })} />
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={() => moveQuestion(i, -1)} className="text-xs font-semibold text-slate-400 hover:text-brand-600">↑</button>
                <button type="button" onClick={() => moveQuestion(i, 1)} className="text-xs font-semibold text-slate-400 hover:text-brand-600">↓</button>
                <button type="button" onClick={() => removeQuestion(i)} className="text-xs font-semibold text-rose-500 hover:underline">Remove</button>
              </div>
            </div>

            <textarea placeholder={`Question ${i + 1}`} className="input-field mb-3 min-h-[70px]" value={q.text} onChange={(e) => updateQuestion(i, { ...q, text: e.target.value })} />

            {(q.type === "mcq" || q.type === "msq") && (
              <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {q.options.map((opt, oi) => (
                  <input key={oi} placeholder={`Option ${String.fromCharCode(65 + oi)}`} className="input-field" value={opt} onChange={(e) => updateOption(i, oi, e.target.value)} />
                ))}
              </div>
            )}

            {q.type === "coding" && (
              <TestCaseEditor value={q.testCases || []} onChange={(testCases) => updateQuestion(i, { ...q, testCases })} />
            )}

            <input
              placeholder={q.type === "msq" ? "Correct answers, comma-separated (e.g. Option A, Option C)" : "Correct answer"}
              className="input-field mb-2"
              value={q.correctAnswer}
              onChange={(e) => updateQuestion(i, { ...q, correctAnswer: e.target.value })}
            />
            <input placeholder="Explanation (optional)" className="input-field" value={q.explanation} onChange={(e) => updateQuestion(i, { ...q, explanation: e.target.value })} />
          </div>
        ))}
      </div>

      <div className="mt-6 flex items-center gap-4">
        <button
          type="button"
          onClick={addQuestion}
          disabled={questions.length >= limits.maxQuestionsPerRequest}
          title={questions.length >= limits.maxQuestionsPerRequest ? `Limit reached: ${limits.maxQuestionsPerRequest} questions per paper` : undefined}
          className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          + Add question
        </button>
        <button onClick={handleSubmit} disabled={busy} className="btn-primary">
          {busy ? "Building..." : "Preview & export"}
        </button>
      </div>
    </div>
  );
}
