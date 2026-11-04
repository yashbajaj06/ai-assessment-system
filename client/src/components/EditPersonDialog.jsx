import { useState } from "react";
import { ROLE_LABELS } from "../utils/roles";

// Change a person's name, email and (where allowed) role.
export default function EditPersonDialog({ person, roles, onSave, onCancel }) {
  const [form, setForm] = useState({ name: person.name, email: person.email, role: person.role });
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSave(form);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" onClick={onCancel}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-soft-lg">
        <h3 className="font-bold text-slate-800">Edit {person.candidateId || "account"}</h3>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">Name</label>
          <input className="input-field" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">Email (they log in with this)</label>
          <input type="email" className="input-field" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        {roles.length > 1 && (
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-500">Role</label>
            <select className="input-field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {roles.map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="btn-secondary !py-1.5 text-sm">Cancel</button>
          <button disabled={busy} className="btn-primary !py-1.5 text-sm">Save</button>
        </div>
      </form>
    </div>
  );
}
