const TYPE_OPTIONS = [
  { value: "mcq", label: "MCQ (single correct)" },
  { value: "msq", label: "MCQ (multiple correct)" },
  { value: "error-finding", label: "Error finding" },
  { value: "coding", label: "Coding" },
  { value: "custom", label: "Custom — describe it" },
];

const TYPE_LABELS = Object.fromEntries(TYPE_OPTIONS.map((t) => [t.value, t.label]));

// "mixed" lets the AI vary the difficulty question by question. Coding has no
// mixed setting - it defaults to Medium - so its default option says so.
function difficultyOptions(type) {
  return [
    { value: "mixed", label: type === "coding" ? "Default (Medium)" : "Mixed (AI decides)" },
    { value: "easy", label: "Easy" },
    { value: "moderate", label: "Medium" },
    { value: "hard", label: "Hard" },
  ];
}

const MAX_QUESTIONS_PER_SECTION = 50;

// The number boxes keep exactly what the person typed (including an empty
// box) while they edit - forcing a value on every keystroke is what made it
// impossible to backspace the "1" away. The value is tidied up when they
// leave the box, and checked again before generating.
function tidyCount(raw) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_QUESTIONS_PER_SECTION);
}

function tidyMarks(raw) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Returns a readable message for the first problem found, or null if the
// sections are fine to send.
export function validateSections(sections) {
  for (let i = 0; i < sections.length; i++) {
    const name = `Section ${String.fromCharCode(65 + i)}`;
    if (!(Number(sections[i].count) >= 1)) return `${name} needs at least 1 question.`;
    if (!(Number(sections[i].marksPerQuestion) > 0)) return `${name} needs marks per question greater than 0.`;
  }
  return null;
}

// Lets the person describe the paper as a set of sections - e.g. "10 MCQs at
// 1 mark each, 5 error-finding questions at 3 marks each". Marks always
// come from the section a question belongs to, never from its difficulty -
// so a hard question can still be worth just 1 mark if that's what its
// section pays. "Custom" sections skip the 4 fixed formats entirely: the
// person types what they want in their own words and the AI decides the
// best format per question.
export default function SectionBuilder({ sections, onChange, maxSections }) {
  const atSectionLimit = Number.isFinite(maxSections) && sections.length >= maxSections;

  function updateSection(index, updates) {
    onChange(sections.map((s, i) => (i === index ? { ...s, ...updates } : s)));
  }

  function addSection() {
    onChange([...sections, { type: "mcq", count: 5, marksPerQuestion: 1, difficulty: "mixed", customPrompt: "" }]);
  }

  function removeSection(index) {
    onChange(sections.filter((_, i) => i !== index));
  }

  const totalQuestions = sections.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
  const totalMarks = sections.reduce((sum, s) => sum + (Number(s.count) || 0) * (Number(s.marksPerQuestion) || 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm font-semibold text-slate-700">Sections</label>
        <span className="text-xs font-medium text-slate-400">
          {totalQuestions} question{totalQuestions !== 1 ? "s" : ""} · {totalMarks} total marks
        </span>
      </div>

      <div className="space-y-3">
        {sections.map((section, i) => (
          <div key={i} className="glass-card !shadow-none !bg-white/60 p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-brand-600">
                Section {String.fromCharCode(65 + i)}
              </span>
              {sections.length > 1 && (
                <button type="button" onClick={() => removeSection(i)} className="text-xs font-semibold text-rose-500 hover:underline">
                  Remove
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Question type</label>
                <select
                  className="input-field"
                  value={section.type}
                  onChange={(e) => updateSection(i, { type: e.target.value })}
                >
                  {TYPE_OPTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">No. of questions</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max={MAX_QUESTIONS_PER_SECTION}
                  placeholder="0"
                  className="input-field"
                  value={section.count}
                  onChange={(e) => {
                    const v = e.target.value;
                    // "" is allowed so the box can be cleared with backspace.
                    updateSection(i, { count: v !== "" && Number(v) > MAX_QUESTIONS_PER_SECTION ? MAX_QUESTIONS_PER_SECTION : v });
                  }}
                  onBlur={(e) => updateSection(i, { count: tidyCount(e.target.value) })}
                />
                {!(Number(section.count) >= 1) && (
                  <p className="mt-1 text-xs text-rose-500">Enter at least 1 question.</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Marks per question</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  placeholder="0"
                  className="input-field"
                  value={section.marksPerQuestion}
                  onChange={(e) => updateSection(i, { marksPerQuestion: e.target.value })}
                  onBlur={(e) => updateSection(i, { marksPerQuestion: tidyMarks(e.target.value) })}
                />
                {!(Number(section.marksPerQuestion) > 0) && (
                  <p className="mt-1 text-xs text-rose-500">Marks must be more than 0.</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Difficulty</label>
                <select
                  aria-label={`Difficulty for section ${String.fromCharCode(65 + i)}`}
                  className="input-field"
                  value={section.difficulty || "mixed"}
                  onChange={(e) => updateSection(i, { difficulty: e.target.value })}
                >
                  {difficultyOptions(section.type).map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {section.type === "custom" && (
              <div className="mt-3">
                <label className="mb-1 block text-xs font-medium text-slate-500">
                  Describe what you want these questions to be
                </label>
                <textarea
                  required
                  placeholder="e.g. 5 true/false questions on time complexity, written as short crisp statements the student marks correct or incorrect"
                  className="input-field min-h-[70px]"
                  value={section.customPrompt || ""}
                  onChange={(e) => updateSection(i, { customPrompt: e.target.value })}
                />
                <p className="mt-1 text-xs text-slate-400">
                  The AI follows this instead of a fixed format — it picks whichever question style fits your description.
                </p>
              </div>
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={addSection}
        disabled={atSectionLimit}
        title={atSectionLimit ? `Limit reached: ${maxSections} section${maxSections === 1 ? "" : "s"} per request` : undefined}
        className="btn-secondary !py-1.5 !px-3 text-xs disabled:cursor-not-allowed disabled:opacity-50"
      >
        + Add section
      </button>
    </div>
  );
}

export { TYPE_LABELS, TYPE_OPTIONS };
