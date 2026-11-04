import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";
import AddCandidates from "../components/AddCandidates";
import CredentialsPanel from "../components/CredentialsPanel";
import SetPasswordDialog from "../components/SetPasswordDialog";
import EditPersonDialog from "../components/EditPersonDialog";
import { ROLE_LABELS } from "../utils/roles";

// Everyone the signed-in person may create and manage. A trainer sees their
// candidates; an admin also sees trainers; the Super Admin sees everyone.
export default function Candidates() {
  const [rows, setRows] = useState(null);
  const [creatable, setCreatable] = useState([]);
  const [role, setRole] = useState("candidate");
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [logins, setLogins] = useState([]);
  const [pwFor, setPwFor] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => {
    api
      .get("/people", { params: { search, role: filter } })
      .then((res) => {
        setRows(res.data.people);
        setCreatable(res.data.canCreate);
      })
      .catch((err) => toast.error(err.friendlyMessage || "Could not load the list."));
  }, [search, filter]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  async function savePassword(value) {
    const p = pwFor;
    try {
      const res = await api.post(`/people/${p.id}/password`, { password: value });
      setLogins([{ name: p.name, email: p.email, candidateId: p.candidateId, password: res.data.password }]);
      setPwFor(null);
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not set the password.");
    }
  }

  async function saveEdit(form) {
    try {
      await api.patch(`/people/${editing.id}`, form);
      toast.success("Saved.");
      setEditing(null);
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not save.");
    }
  }

  async function toggle(p) {
    try {
      await api.patch(`/people/${p.id}/toggle-disable`);
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not update.");
    }
  }

  async function remove(p) {
    if (!window.confirm(`Delete ${p.name} (${p.email})? This can't be undone.`)) return;
    try {
      await api.delete(`/people/${p.id}`);
      toast.success("Deleted.");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not delete.");
    }
  }

  const useRole = creatable.includes(role) ? role : creatable[0] || "candidate";
  const plural = creatable.length > 1 ? "People" : "Candidates";

  return (
    <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="section-title">{plural}</h1>
          <p className="text-sm text-slate-500">Create accounts here, edit or delete them, and put them in batches.</p>
        </div>
        <Link to="/batches" className="btn-secondary text-sm">Batches</Link>
      </div>

      <CredentialsPanel rows={logins} onClose={() => setLogins([])} />
      {pwFor && <SetPasswordDialog who={`${pwFor.name} (${pwFor.email})`} onSave={savePassword} onCancel={() => setPwFor(null)} />}
      {editing && <EditPersonDialog person={editing} roles={creatable} onSave={saveEdit} onCancel={() => setEditing(null)} />}

      <div className="grid gap-6 lg:grid-cols-[1fr,2fr]">
        <ThreeDCard flat className="h-fit p-5">
          {creatable.length > 1 && (
            <div className="mb-3">
              <label className="mb-1 block text-xs font-semibold text-slate-500">Create a</label>
              <select className="input-field" value={useRole} onChange={(e) => setRole(e.target.value)}>
                {creatable.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
          )}
          <AddCandidates
            role={useRole}
            label={`New ${ROLE_LABELS[useRole].toLowerCase()}s`}
            onDone={(created) => {
              setLogins((l) => [...created.map((r) => ({ name: r.name, email: r.email, candidateId: r.candidateId, password: r.password })), ...l]);
              load();
            }}
          />
        </ThreeDCard>

        <div>
          <div className="mb-3 flex gap-2">
            <input className="input-field" placeholder="Search by name, email or ID" value={search} onChange={(e) => setSearch(e.target.value)} />
            {creatable.length > 1 && (
              <select className="input-field !w-40" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">All roles</option>
                {creatable.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            )}
          </div>
          {!rows ? (
            <Loader label="Loading..." />
          ) : rows.length === 0 ? (
            <ThreeDCard flat className="p-8 text-center text-slate-500">Nobody here yet.</ThreeDCard>
          ) : (
            <ThreeDCard flat className="overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Person</th>
                    <th className="px-4 py-3">Role / ID</th>
                    <th className="px-4 py-3">Batches</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b border-slate-50 last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-700">{p.name}{p.isDisabled && <span className="ml-2 text-xs text-rose-500">Disabled</span>}</p>
                        <p className="text-xs text-slate-400">{p.email}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {ROLE_LABELS[p.role]}
                        {p.candidateId && <span className="ml-1 font-mono">{p.candidateId}</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{p.batches.map((b) => b.name).join(", ") || "None"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold">
                        <button onClick={() => setEditing(p)} className="mr-3 text-brand-600 hover:underline">Edit</button>
                        <button onClick={() => setPwFor(p)} className="mr-3 text-brand-600 hover:underline">Set password</button>
                        <button onClick={() => toggle(p)} className={`mr-3 hover:underline ${p.isDisabled ? "text-emerald-600" : "text-amber-600"}`}>
                          {p.isDisabled ? "Enable" : "Disable"}
                        </button>
                        <button onClick={() => remove(p)} className="text-rose-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ThreeDCard>
          )}
        </div>
      </div>
    </div>
  );
}
