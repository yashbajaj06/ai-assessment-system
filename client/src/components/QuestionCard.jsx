import QuestionEditor from "./QuestionEditor";
import { isChoice, isCorrectOption } from "../utils/questionEdit";

const DIFFICULTY_STYLE = {
  easy: "bg-emerald-50 text-emerald-700",
  moderate: "bg-amber-50 text-amber-700",
  hard: "bg-rose-50 text-rose-700",
};
const DIFFICULTY_LABEL = { easy: "Easy", moderate: "Medium", hard: "Hard" };

const iconButton =
  "rounded px-1.5 py-0.5 text-sm font-semibold text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent";
const textButton = "text-xs font-semibold hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50";

// One question in the preview. Shows the question, with controls to edit it
// in place, move it up/down within its section, regenerate it, delete it, or
// add a new question below it. Every callback is optional, so the card also
// works as a plain read-only view.
export default function QuestionCard({
  question,
  index,
  isEditing = false,
  regenerating = false,
  invalidMessage = null,
  onRegenerate,
  onToggleEdit,
  onChange,
  onDelete,
  onMove,
  canMoveUp = false,
  canMoveDown = false,
  onAddBelow,
}) {
  const marks = Number(question.marks) > 0 ? Number(question.marks) : 1;
  const n = index + 1;
  const busyLock = regenerating; // don't let edits and a regenerate overwrite each other

  return (
    <div
      id={question._key ? `q-${question._key}` : undefined}
      className={`glass-card !bg-white/80 p-5 transition-opacity ${regenerating ? "opacity-60" : ""} ${
        invalidMessage ? "ring-2 ring-rose-300" : ""
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-brand-700">
            {marks} mark{marks !== 1 ? "s" : ""}
          </span>
          {question.difficulty && (
            <span
              className={`rounded-full px-2 py-1 text-[11px] font-semibold ${
                DIFFICULTY_STYLE[question.difficulty] || "bg-slate-100 text-slate-600"
              }`}
            >
              {DIFFICULTY_LABEL[question.difficulty] || question.difficulty}
            </span>
          )}
          <span className="text-xs text-slate-400">{question.type}</span>
        </div>

        <div className="flex items-center gap-2">
          {onMove && (
            <>
              <button
                type="button"
                aria-label={`Move question ${n} up`}
                title="Move up"
                disabled={!canMoveUp}
                onClick={() => onMove(question._key, -1)}
                className={iconButton}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move question ${n} down`}
                title="Move down"
                disabled={!canMoveDown}
                onClick={() => onMove(question._key, 1)}
                className={iconButton}
              >
                ↓
              </button>
            </>
          )}
          {onToggleEdit && (
            <button
              type="button"
              aria-label={`${isEditing ? "Finish editing" : "Edit"} question ${n}`}
              disabled={busyLock}
              onClick={() => onToggleEdit(question._key)}
              className={`${textButton} text-brand-600`}
            >
              {isEditing ? "Done" : "Edit"}
            </button>
          )}
          {onRegenerate && (
            <button
              type="button"
              aria-label={`Regenerate question ${n}`}
              onClick={() => onRegenerate(question._key)}
              disabled={regenerating || isEditing}
              title={isEditing ? "Finish editing first - regenerating replaces the whole question" : undefined}
              className={`${textButton} text-brand-600 disabled:cursor-wait`}
            >
              {regenerating ? "Regenerating..." : "Regenerate"}
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              aria-label={`Delete question ${n}`}
              onClick={() => onDelete(question._key)}
              className={`${textButton} text-rose-500`}
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {invalidMessage && <p className="mb-2 text-sm font-medium text-rose-600">Question {n} {invalidMessage}</p>}

      {isEditing && onChange ? (
        <div className="mt-3">
          <QuestionEditor question={question} onChange={onChange} />
        </div>
      ) : (
        <>
          <p className="mb-3 whitespace-pre-wrap font-medium text-slate-800">
            {n}. {question.text || <span className="italic text-slate-400">(empty question)</span>}
          </p>

          {isChoice(question.type) && (
            <ul className="ml-4 list-disc space-y-1 text-sm text-slate-600">
              {(question.options || []).map((opt, i) => (
                <li key={i}>{opt || <span className="italic text-slate-400">(empty option)</span>}</li>
              ))}
            </ul>
          )}

          {(question.correctAnswer || question.explanation) && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-xs font-semibold text-slate-500">Show answer</summary>
              <div className="mt-2 rounded-lg bg-slate-50 p-3 text-slate-700">
                {isChoice(question.type) ? (
                  <ul className="space-y-1">
                    {(question.options || []).map((opt, i) =>
                      isCorrectOption(question, opt) ? (
                        <li key={i} className="font-semibold">
                          {String.fromCharCode(65 + i)}. {opt}
                        </li>
                      ) : null
                    )}
                  </ul>
                ) : (
                  <pre className={`whitespace-pre-wrap ${question.type === "coding" ? "font-mono text-xs" : "font-sans"}`}>
                    {question.correctAnswer}
                  </pre>
                )}
                {question.explanation && <p className="mt-2 text-xs text-slate-500">{question.explanation}</p>}
              </div>
            </details>
          )}
        </>
      )}

      {onAddBelow && (
        <div className="mt-3 border-t border-slate-100 pt-2">
          <button
            type="button"
            aria-label={`Add a question below question ${n}`}
            onClick={() => onAddBelow(question._key)}
            className={`${textButton} text-slate-500`}
          >
            + Add question below
          </button>
        </div>
      )}
    </div>
  );
}
