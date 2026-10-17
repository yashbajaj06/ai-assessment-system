import {
  DIFFICULTY_CHOICES,
  TYPE_CHOICES,
  addOption,
  changeType,
  isChoice,
  isCorrectOption,
  removeOption,
  renameOption,
  toggleCorrect,
} from "../utils/questionEdit";

// Edit form for one question: wording, type, difficulty, marks, options, the
// correct answer(s) and the explanation. Changes apply straight away (the
// parent keeps the state); there is no separate "save" step.
//
// For choice questions the correct answer is picked from the options with a
// radio button / checkbox rather than typed - a typed answer that differs by
// one character from its option would silently stop matching.
export default function QuestionEditor({ question, onChange }) {
  const choice = isChoice(question.type);
  const marksInvalid = !(Number(question.marks) > 0);
  const label = "mb-1 block text-xs font-medium text-slate-500";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={label}>Type</label>
          <select
            aria-label="Question type"
            className="input-field"
            value={question.type}
            onChange={(e) => onChange(changeType(question, e.target.value))}
          >
            {TYPE_CHOICES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Difficulty</label>
          <select
            aria-label="Difficulty"
            className="input-field"
            value={question.difficulty || "moderate"}
            onChange={(e) => onChange({ ...question, difficulty: e.target.value })}
          >
            {DIFFICULTY_CHOICES.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Marks</label>
          <input
            aria-label="Marks"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.5"
            placeholder="0"
            className="input-field"
            value={question.marks}
            onChange={(e) => onChange({ ...question, marks: e.target.value })}
          />
          {marksInvalid && <p className="mt-1 text-xs text-rose-500">Marks must be more than 0.</p>}
        </div>
      </div>

      <div>
        <label className={label}>Question</label>
        <textarea
          aria-label="Question text"
          className="input-field min-h-[90px]"
          value={question.text}
          onChange={(e) => onChange({ ...question, text: e.target.value })}
        />
      </div>

      {choice ? (
        <div>
          <label className={label}>
            Options — {question.type === "msq" ? "tick every correct one" : "select the correct one"}
          </label>
          <div className="space-y-2">
            {(question.options || []).map((opt, i) => {
              const letter = String.fromCharCode(65 + i);
              return (
                <div key={i} className="flex items-center gap-2">
                  <input
                    aria-label={`Mark option ${letter} as correct`}
                    type={question.type === "msq" ? "checkbox" : "radio"}
                    name={`correct-${question._key}`}
                    checked={isCorrectOption(question, opt)}
                    onChange={() => onChange(toggleCorrect(question, i))}
                  />
                  <span className="w-5 text-sm font-semibold text-slate-500">{letter}.</span>
                  <input
                    aria-label={`Option ${letter}`}
                    className="input-field flex-1"
                    value={opt}
                    onChange={(e) => onChange(renameOption(question, i, e.target.value))}
                  />
                  <button
                    type="button"
                    aria-label={`Remove option ${letter}`}
                    disabled={(question.options || []).length <= 2}
                    onClick={() => onChange(removeOption(question, i))}
                    className="px-1 text-lg leading-none text-slate-400 hover:text-rose-500 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
          <button type="button" onClick={() => onChange(addOption(question))} className="btn-secondary mt-2 !px-3 !py-1.5 text-xs">
            + Add option
          </button>
          {question.type === "msq" && (question.options || []).some((o) => String(o).includes(",")) && (
            <p className="mt-2 text-xs text-amber-600">
              An option contains a comma. Multiple-answer questions are marked by splitting on commas, so please
              reword it without one.
            </p>
          )}
        </div>
      ) : (
        <div>
          <label className={label}>
            {question.type === "coding" ? "Reference solution (language-neutral pseudocode)" : "Model answer"}
          </label>
          <textarea
            aria-label="Correct answer"
            className={`input-field min-h-[90px] ${question.type === "coding" ? "font-mono text-xs" : ""}`}
            value={question.correctAnswer || ""}
            onChange={(e) => onChange({ ...question, correctAnswer: e.target.value })}
          />
        </div>
      )}

      <div>
        <label className={label}>Explanation (shown in the answer key)</label>
        <textarea
          aria-label="Explanation"
          className="input-field min-h-[70px]"
          value={question.explanation || ""}
          onChange={(e) => onChange({ ...question, explanation: e.target.value })}
        />
      </div>
    </div>
  );
}
