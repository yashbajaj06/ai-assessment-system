const LEVELS = [
  { key: "easy", label: "Easy", color: "from-emerald-400 to-emerald-600" },
  { key: "moderate", label: "Moderate", color: "from-amber-400 to-amber-600" },
  { key: "hard", label: "Hard", color: "from-rose-400 to-rose-600" },
];

export default function DifficultySelector({ counts, onChange }) {
  const total = (counts.easy || 0) + (counts.moderate || 0) + (counts.hard || 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm font-semibold text-slate-700">Difficulty split</label>
        <span className="text-xs font-medium text-slate-400">{total} question{total !== 1 ? "s" : ""} total</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {LEVELS.map((level) => (
          <div key={level.key} className="glass-card !shadow-none !bg-white/60 p-3">
            <div className={`mb-2 inline-block rounded-full bg-gradient-to-r ${level.color} px-2 py-0.5 text-[11px] font-bold text-white`}>
              {level.label}
            </div>
            <input
              type="number"
              min="0"
              max="50"
              value={counts[level.key] || 0}
              onChange={(e) => onChange({ ...counts, [level.key]: Math.max(0, Number(e.target.value)) })}
              className="input-field"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
