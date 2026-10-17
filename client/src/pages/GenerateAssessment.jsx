import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { streamGenerate } from "../api/streamGenerate";
import ThreeDCard from "../components/ThreeDCard";
import SectionBuilder, { validateSections } from "../components/SectionBuilder";
import GenerationProgress from "../components/GenerationProgress";
import BrandingFields from "../components/BrandingFields";
import usePlatformSettings from "../hooks/usePlatformSettings";
import { limitMessage, pickCategory } from "../utils/limits";

const CATEGORY_LABELS = { technical: "Technical", "non-technical": "Non-Technical" };

export default function GenerateAssessment() {
  const limits = usePlatformSettings();
  const [form, setForm] = useState({
    topic: "",
    category: "technical",
    totalDurationMinutes: 60,
    includeAnswerKey: true,
    negativeMarkingEnabled: false,
    negativeMarkingValue: 0.25,
    instituteName: "",
    examTitle: "",
    logo: "",
  });
  const [sections, setSections] = useState([
    { type: "mcq", count: 10, marksPerQuestion: 1, difficulty: "mixed" },
    { type: "coding", count: 2, marksPerQuestion: 5, difficulty: "mixed" },
  ]);
  const [busy, setBusy] = useState(false);
  // Live progress while the paper is being written: { labels, done, currentIndex }
  const [progress, setProgress] = useState(null);
  const abortRef = useRef(null);
  const navigate = useNavigate();

  // If an admin has turned off the chosen category, move to an allowed one.
  useEffect(() => {
    setForm((f) => {
      const next = pickCategory(f.category, limits);
      return next === f.category ? f : { ...f, category: next };
    });
  }, [limits]);

  // Leaving the page stops the generation (the server also notices and stops).
  useEffect(() => () => abortRef.current && abortRef.current.abort(), []);

  function cancelGeneration() {
    if (abortRef.current) abortRef.current.abort();
  }

  async function handleGenerate(e) {
    e.preventDefault();

    const sectionProblem = validateSections(sections);
    if (sectionProblem) {
      toast.error(sectionProblem);
      return;
    }

    const questionCount = sections.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
    const limitProblem = limitMessage(limits, {
      category: form.category,
      sectionCount: sections.length,
      questionCount,
    });
    if (limitProblem) {
      toast.error(limitProblem);
      return;
    }

    setBusy(true);
    setProgress({ labels: [], done: 0, currentIndex: null });
    const controller = new AbortController();
    abortRef.current = controller;

    const payload = {
      topic: form.topic,
      category: form.category,
      // Boxes can hold raw typed text while editing - send real numbers.
      sections: sections.map((s) => ({
        ...s,
        count: Number(s.count),
        marksPerQuestion: Number(s.marksPerQuestion),
      })),
      totalDurationMinutes: Number(form.totalDurationMinutes),
      includeAnswerKey: form.includeAnswerKey,
      negativeMarking: { enabled: form.negativeMarkingEnabled, value: Number(form.negativeMarkingValue) },
      branding: { instituteName: form.instituteName, examTitle: form.examTitle, logo: form.logo || undefined },
    };

    let assessment = null;
    let serverError = null;
    try {
      await streamGenerate(
        payload,
        (event) => {
          if (event.event === "start") {
            setProgress({ labels: event.sections || [], done: 0, currentIndex: null });
          } else if (event.event === "section_start") {
            setProgress((p) => ({ ...p, currentIndex: event.index }));
          } else if (event.event === "section_done") {
            setProgress((p) => ({ ...p, done: event.done, currentIndex: null }));
          } else if (event.event === "result") {
            assessment = event.assessment;
          } else if (event.event === "error") {
            serverError = event.message;
          }
        },
        controller.signal
      );

      if (serverError) throw new Error(serverError);
      if (!assessment) throw new Error("Generation ended unexpectedly. Please try again.");

      sessionStorage.setItem("aas_preview", JSON.stringify(assessment));
      toast.success("Questions generated!");
      navigate("/preview");
    } catch (err) {
      if (err.name === "AbortError") {
        toast("Generation cancelled.");
      } else {
        toast.error(err.friendlyMessage || err.message || "Generation failed.");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-14">
      <h1 className="section-title mb-2">Generate for me</h1>
      <p className="mb-8 text-slate-500">
        Describe the paper as sections — e.g. 10 MCQs at 1 mark, 5 error-finding questions at 3 marks. Real, AI-researched questions come back matching it.
      </p>

      <ThreeDCard className="p-8">
        <form onSubmit={handleGenerate} className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Topic / Subject</label>
              <input required placeholder="e.g. Java, DBMS, Operating Systems" className="input-field" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Category</label>
              <select className="input-field" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {limits.allowedCategories.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c] || c}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-400">Coding questions are set up per-section below, under Technical.</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Duration (minutes, optional)</label>
              <input type="number" min="0" className="input-field" value={form.totalDurationMinutes} onChange={(e) => setForm({ ...form, totalDurationMinutes: e.target.value })} />
            </div>
            <div className="flex items-center gap-3 pt-6">
              <input id="answerkey" type="checkbox" checked={form.includeAnswerKey} onChange={(e) => setForm({ ...form, includeAnswerKey: e.target.checked })} />
              <label htmlFor="answerkey" className="text-sm font-medium text-slate-600">Include answer key</label>
            </div>
          </div>

          <SectionBuilder sections={sections} onChange={setSections} maxSections={limits.maxSectionsPerRequest} />
          <p className="-mt-3 text-xs text-slate-400">
            Limits on this platform: up to {limits.maxQuestionsPerRequest} questions and {limits.maxSectionsPerRequest} sections per paper.
          </p>
          <p className="-mt-3 text-xs text-slate-400">
            Pick Easy, Medium or Hard for each section, or leave it on the default and the AI varies it (coding defaults to Medium). Difficulty never changes marks or appears on the paper — marks always come from the section.
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex items-center gap-3">
              <input id="negmark" type="checkbox" checked={form.negativeMarkingEnabled} onChange={(e) => setForm({ ...form, negativeMarkingEnabled: e.target.checked })} />
              <label htmlFor="negmark" className="text-sm font-medium text-slate-600">Enable negative marking</label>
            </div>
            {form.negativeMarkingEnabled && (
              <input type="number" step="0.25" min="0" placeholder="Deduction per wrong answer" className="input-field" value={form.negativeMarkingValue} onChange={(e) => setForm({ ...form, negativeMarkingValue: e.target.value })} />
            )}
          </div>

          <details className="rounded-xl border border-slate-200 bg-white/50 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">Branding (optional)</summary>
            <BrandingFields
              value={{ instituteName: form.instituteName, examTitle: form.examTitle, logo: form.logo }}
              onChange={(b) => setForm({ ...form, instituteName: b.instituteName, examTitle: b.examTitle, logo: b.logo })}
            />
          </details>

          <button disabled={busy} className="btn-primary w-full text-base">
            {busy ? "Generating..." : "Generate questions"}
          </button>
          {busy && progress && (
            <GenerationProgress
              labels={progress.labels}
              done={progress.done}
              currentIndex={progress.currentIndex}
              onCancel={cancelGeneration}
            />
          )}
        </form>
      </ThreeDCard>
    </div>
  );
}
