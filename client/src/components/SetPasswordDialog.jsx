import { useState } from "react";

// Asks for a new password for someone. Leave it empty to have one generated.
// (An old password can't be shown: only a scrambled copy is ever stored.)
export default function SetPasswordDialog({ who, onSave, onCancel }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const tooShort = value !== "" && value.length < 8;

  async function submit(e) {
    e.preventDefault();
    if (tooShort) return;
    setBusy(true);
    try {
      await onSave(value);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={onCancel}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-soft-lg">
        <h3 className="font-bold text-slate-800">Set a new password</h3>
        <p className="mb-3 text-xs text-slate-500">For {who}. Their old password stops working and they are logged out everywhere.</p>
        <input
          autoFocus
          className="input-field font-mono"
          placeholder="Type a password, or leave empty to generate one"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {tooShort && <p className="mt-1 text-xs text-rose-600">Use at least 8 characters.</p>}
        <p className="mt-2 text-xs text-slate-400">Saved passwords can't be shown again, because only a scrambled copy is kept. That is why this sets a new one.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-secondary !py-1.5 text-sm">Cancel</button>
          <button disabled={busy || tooShort} className="btn-primary !py-1.5 text-sm">{value ? "Set password" : "Generate"}</button>
        </div>
      </form>
    </div>
  );
}
