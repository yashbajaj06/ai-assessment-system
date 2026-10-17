// Test cases for a coding question. When there is at least one, student code is
// run against them and marked by how many it passes. Hidden ones are never shown to students.
export default function TestCaseEditor({ value = [], onChange }) {
  const set = (i, patch) => onChange(value.map((t, n) => (n === i ? { ...t, ...patch } : t)));

  return (
    <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
      <p className="mb-1 text-xs font-semibold text-slate-700">Test cases (optional)</p>
      <p className="mb-3 text-[11px] text-slate-500">
        Add these to mark coding answers automatically. Students then write JavaScript: the program reads its input from the
        variable <code>input</code> (or standard input) and prints the answer with <code>console.log</code>. Marks are given in
        proportion to the tests passed. Leave this empty to grade the answer yourself.
      </p>
      <div className="space-y-2">
        {value.map((t, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
            <textarea
              rows={2}
              placeholder="Input"
              aria-label={`Test ${i + 1} input`}
              className="input-field font-mono text-xs"
              value={t.input || ""}
              onChange={(e) => set(i, { input: e.target.value })}
            />
            <textarea
              rows={2}
              placeholder="Expected output"
              aria-label={`Test ${i + 1} expected output`}
              className="input-field font-mono text-xs"
              value={t.expectedOutput || ""}
              onChange={(e) => set(i, { expectedOutput: e.target.value })}
            />
            <label className="flex items-center gap-1 text-xs text-slate-600">
              <input type="checkbox" checked={!!t.hidden} onChange={(e) => set(i, { hidden: e.target.checked })} />
              Hidden
            </label>
            <button type="button" onClick={() => onChange(value.filter((_, n) => n !== i))} className="text-xs font-semibold text-rose-500 hover:underline">
              Remove
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={value.length >= 20}
        onClick={() => onChange([...value, { input: "", expectedOutput: "", hidden: false }])}
        className="btn-secondary mt-3 !py-1 !px-3 text-xs disabled:opacity-50"
      >
        + Add test case
      </button>
    </div>
  );
}
