const LEVELS = [
  { key: "easy", label: "Easy", color: "from-emerald-400 to-emerald-600" },
  { key: "moderate", label: "Moderate", color: "from-amber-400 to-amber-600" },
  { key: "hard", label: "Hard", color: "from-rose-400 to-rose-600" },
];

// Lets the person set how many marks each difficulty level is worth, so
// harder questions can carry more weight than easy ones on the same paper.
export default function MarksByDifficulty({ marks, onChange, difficultyCounts }) {
  return (
    <div className="space-y-3">
      <label className="text-sm font-semibold text-slate-700">Marks per difficulty level</label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {LEVELS.map((level) => (
          <div key={level.key} className="glass-card !shadow-none !bg-white/60 p-3">
            <div className={`mb-2 inline-block rounded-full bg-gradient-to-r ${level.color} px-2 py-0.5 text-[11px] font-bold text-white`}>
              {level.label}
              {difficultyCounts && !difficultyCounts[level.key] ? " (0 chosen)" : ""}
            </div>
            <input
              type="number"
              min="0.5"
              step="0.5"
              value={marks[level.key]}
              onChange={(e) => onChange({ ...marks, [level.key]: Math.max(0, Number(e.target.value)) })}
              className="input-field"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
