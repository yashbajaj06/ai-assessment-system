import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";
import ThreeDCard from "../components/ThreeDCard";
import QuestionCard from "../components/QuestionCard";
import {
  TYPE_CHOICES,
  addQuestion,
  canMove,
  existingTexts,
  insertBelow,
  moveQuestion,
  recompute,
  sectionDifficulty,
  toPayload,
  validateQuestion,
  validateQuestions,
  withKeys,
} from "../utils/questionEdit";

export default function Preview() {
  const [assessment, setAssessment] = useState(null);
  const [versions, setVersions] = useState(null);
  const [busy, setBusy] = useState(false);
  // Questions are tracked by their `_key`, never by position: positions shift
  // when questions are moved, added or deleted, and a slow Regenerate still
  // has to land on the right question when it finally comes back.
  const [regenerating, setRegenerating] = useState(() => new Set());
  const [editing, setEditing] = useState(() => new Set());
  // Becomes true once an export was blocked, so problems then stay highlighted.
  const [showProblems, setShowProblems] = useState(false);
  const [addType, setAddType] = useState("mcq");
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const raw = sessionStorage.getItem("aas_preview");
    if (!raw) {
      navigate("/generate");
      return;
    }
    const parsed = JSON.parse(raw);
    setAssessment({ ...parsed, questions: withKeys(parsed.questions) });
  }, [navigate]);

  // Keep sessionStorage in sync with the latest state, so a refresh or an
  // export never sees an older copy of the paper.
  useEffect(() => {
    if (assessment) sessionStorage.setItem("aas_preview", JSON.stringify(assessment));
  }, [assessment]);

  // Totals shown in the header always come from the questions themselves.
  const totals = useMemo(() => (assessment ? recompute(assessment) : null), [assessment]);

  if (!assessment) return null;

  const questions = assessment.questions;

  // ---------- helpers ----------
  function scrollToQuestion(key) {
    setTimeout(() => {
      const el = document.getElementById(`q-${key}`);
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  function openEditor(key) {
    setEditing((prev) => new Set(prev).add(key));
  }

  function updateQuestions(updater) {
    setAssessment((prev) => ({ ...prev, questions: updater(prev.questions) }));
  }

  // Stops an export/save when a question is incomplete, opens that question
  // for editing and says what's wrong, instead of sending a broken paper.
  function ensureValid() {
    const problem = validateQuestions(questions);
    if (!problem) return true;
    setShowProblems(true);
    openEditor(problem.key);
    toast.error(`Question ${problem.index + 1} ${problem.message}`);
    scrollToQuestion(problem.key);
    return false;
  }

  // ---------- editing ----------
  function toggleEdit(key) {
    setEditing((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function changeQuestion(key, updated) {
    updateQuestions((qs) => qs.map((q) => (q._key === key ? updated : q)));
  }

  function move(key, direction) {
    updateQuestions((qs) => moveQuestion(qs, key, direction));
  }

  function addBelow(key) {
    const result = insertBelow(questions, key);
    if (!result.newKey) return;
    updateQuestions(() => result.questions);
    openEditor(result.newKey);
    scrollToQuestion(result.newKey);
  }

  function addAtEnd() {
    const result = addQuestion(questions, addType);
    updateQuestions(() => result.questions);
    openEditor(result.newKey);
    scrollToQuestion(result.newKey);
  }

  function restoreQuestion(removed, index) {
    updateQuestions((qs) => {
      if (qs.some((q) => q._key === removed._key)) return qs; // already back
      const next = [...qs];
      next.splice(Math.min(index, next.length), 0, removed);
      return next;
    });
  }

  function deleteQuestion(key) {
    if (questions.length <= 1) {
      toast.error("A paper needs at least one question.");
      return;
    }
    const index = questions.findIndex((q) => q._key === key);
    if (index === -1) return;
    const removed = questions[index];

    updateQuestions((qs) => qs.filter((q) => q._key !== key));
    setEditing((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });

    toast(
      (t) => (
        <span className="flex items-center gap-3 text-sm">
          Question {index + 1} deleted
          <button
            type="button"
            className="font-semibold text-brand-600 hover:underline"
            onClick={() => {
              restoreQuestion(removed, index);
              toast.dismiss(t.id);
            }}
          >
            Undo
          </button>
        </span>
      ),
      { duration: 6000 }
    );
  }

  // ---------- regenerate ----------
  async function regenerate(key) {
    const q = questions.find((x) => x._key === key);
    if (!q || regenerating.has(key)) return;

    setRegenerating((prev) => new Set(prev).add(key));
    try {
      const res = await api.post("/assessments/regenerate-question", {
        topic: assessment.topic,
        category: assessment.category,
        type: q.customPrompt ? "custom" : q.type,
        customPrompt: q.customPrompt,
        // Keep a section's chosen difficulty when replacing one of its questions.
        difficulty: sectionDifficulty(assessment, q),
        // The whole paper, so the replacement is different from every question in it.
        existingQuestions: existingTexts(questions),
      });
      // Functional update, matched by key: build from the LATEST state (other
      // questions may have been edited, moved or regenerated while this was
      // loading) and put the result on the same question wherever it is now.
      // If it was deleted in the meantime, nothing happens.
      updateQuestions((qs) =>
        qs.map((qq) =>
          qq._key === key
            ? { ...res.data.question, _key: key, marks: qq.marks, section: qq.section, customPrompt: qq.customPrompt }
            : qq
        )
      );
      toast.success("Question regenerated.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Regeneration failed.");
    } finally {
      setRegenerating((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  // ---------- export / save ----------
  async function download(format) {
    if (!ensureValid()) return;
    setBusy(true);
    try {
      const res = await api.post(`/assessments/export/${format}`, { assessment: toPayload(assessment) }, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${assessment.topic.replace(/\s+/g, "_")}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      // With responseType: "blob", a JSON error body from the server arrives
      // as an unparsed Blob, not JSON - axios can't read err.response.data.message
      // directly. Decode it ourselves so the real reason reaches the user
      // instead of a generic "Export failed."
      let message = err.friendlyMessage || "Export failed.";
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed.message) message = parsed.message;
        } catch {
          // response wasn't JSON - keep the fallback message
        }
      }
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function saveToAccount() {
    if (!user) {
      toast.error("Log in to save this assessment.");
      return navigate("/login");
    }
    if (!ensureValid()) return;
    setBusy(true);
    try {
      await api.post("/assessments/save", { assessment: toPayload(assessment) });
      toast.success("Saved to your history!");
    } catch (err) {
      toast.error(err.friendlyMessage || "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function makeVersions() {
    if (!ensureValid()) return;
    setBusy(true);
    try {
      const res = await api.post("/assessments/versions", { assessment: toPayload(assessment), count: 2 });
      setVersions(res.data.versions);
      toast.success("Shuffled versions ready below.");
    } catch (err) {
      toast.error("Could not generate versions.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-14">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="section-title">{assessment.topic}</h1>
          <p className="text-sm text-slate-500">
            {totals.totalQuestions} questions · {totals.totalMarks} marks · {assessment.category} ·{" "}
            {assessment.mode === "generated" ? "AI generated" : "Manually built"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            You can edit, reorder, add or delete any question below before downloading.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button onClick={() => download("pdf")} disabled={busy} className="btn-secondary">Download PDF</button>
          <button onClick={() => download("docx")} disabled={busy} className="btn-secondary">Download DOCX</button>
          <button onClick={() => download("json")} disabled={busy} className="btn-secondary">Download JSON</button>
          <button onClick={() => download("csv")} disabled={busy} className="btn-secondary">Download CSV</button>
          <button onClick={saveToAccount} disabled={busy} className="btn-secondary">Save to account</button>
          <button onClick={makeVersions} disabled={busy} className="btn-primary">Shuffle versions</button>
        </div>
      </div>

      <div className="space-y-4">
        {questions.map((q, i) => (
          <div key={q._key}>
            {q.section && q.section !== questions[i - 1]?.section && (
              <h2 className={`mb-3 border-b border-slate-200 pb-1 text-sm font-bold text-brand-700 ${i > 0 ? "mt-6" : ""}`}>
                {q.section}
              </h2>
            )}
            <QuestionCard
              question={q}
              index={i}
              isEditing={editing.has(q._key)}
              regenerating={regenerating.has(q._key)}
              invalidMessage={showProblems ? validateQuestion(q) : null}
              onRegenerate={assessment.mode === "generated" ? regenerate : null}
              onToggleEdit={toggleEdit}
              onChange={(updated) => changeQuestion(q._key, updated)}
              onDelete={deleteQuestion}
              onMove={move}
              canMoveUp={canMove(questions, q._key, -1)}
              canMoveDown={canMove(questions, q._key, 1)}
              onAddBelow={addBelow}
            />
          </div>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4">
        <span className="text-sm font-semibold text-slate-600">Add a question</span>
        <select
          aria-label="Type of question to add"
          className="input-field !w-auto"
          value={addType}
          onChange={(e) => setAddType(e.target.value)}
        >
          {TYPE_CHOICES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <button type="button" onClick={addAtEnd} className="btn-secondary !py-1.5 !px-3 text-sm">
          + Add question
        </button>
      </div>

      {versions && (
        <div className="mt-12">
          <h2 className="section-title mb-4 text-xl">Shuffled versions</h2>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {versions.map((v) => (
              <ThreeDCard key={v.label} className="p-5">
                <h3 className="mb-3 font-bold text-brand-700">{v.label}</h3>
                <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600">
                  {v.questions.map((q, i) => (
                    <li key={i}>{q.text}</li>
                  ))}
                </ol>
              </ThreeDCard>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
