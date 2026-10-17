// Live progress while a paper is being written. Sections are written one
// after another, so this can say exactly which one is done and which is in
// progress, instead of a spinner that gives no sense of how far along it is.
export default function GenerationProgress({ labels = [], done = 0, currentIndex = null, onCancel }) {
  const total = labels.length;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const finishing = total > 0 && done >= total;

  return (
    <div className="rounded-xl border border-brand-100 bg-white/70 p-4" aria-live="polite">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-700">
          {total === 0 ? "Starting…" : done === 0 ? `Writing section 1 of ${total}…` : `Section ${done} of ${total} done`}
        </p>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-xs font-semibold text-rose-500 hover:underline">
            Cancel
          </button>
        )}
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
      >
        <div className="h-full rounded-full bg-brand-500 transition-all duration-500" style={{ width: `${percent}%` }} />
      </div>

      {total > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {labels.map((label, i) => {
            const isDone = i < done;
            const isCurrent = !isDone && i === currentIndex;
            return (
              <li
                key={i}
                data-state={isDone ? "done" : isCurrent ? "working" : "waiting"}
                className={isDone ? "text-slate-600" : isCurrent ? "font-medium text-brand-700" : "text-slate-400"}
              >
                <span className="mr-2 inline-block w-4 text-center">
                  {isDone ? "✓" : isCurrent ? <span className="inline-block animate-pulse">●</span> : "○"}
                </span>
                {label}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-3 text-xs text-slate-400">
        {finishing
          ? "Putting the paper together…"
          : "Each section is written with the earlier ones in mind, so questions don't repeat. This can take a minute."}
      </p>
    </div>
  );
}
