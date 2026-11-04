import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import api from "../../api/axios";
import ThreeDCard from "../../components/ThreeDCard";
import Loader from "../../components/Loader";
import CredentialsPanel from "../../components/CredentialsPanel";
import SetPasswordDialog from "../../components/SetPasswordDialog";
import EditPersonDialog from "../../components/EditPersonDialog";
import { useAuth } from "../../context/AuthContext";
import { roleLabel } from "../../utils/roles";

// The Super Admin makes admin and trainer accounts here.
function NewStaff({ onDone }) {
  const [form, setForm] = useState({ name: "", email: "", role: "trainer" });
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post("/admin/users", form);
      setForm({ name: "", email: "", role: form.role });
      onDone({ name: res.data.user.name, email: res.data.user.email, candidateId: "", password: res.data.password });
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not create the account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl bg-white/70 p-4">
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-500">Name</label>
        <input className="input-field" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-500">Email</label>
        <input type="email" className="input-field" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-500">Role</label>
        <select className="input-field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="trainer">Trainer</option>
          <option value="admin">Admin</option>
          <option value="super_admin">Super Admin</option>
        </select>
      </div>
      <button disabled={busy} className="btn-primary text-sm">Create account</button>
    </form>
  );
}

export default function AdminUsers() {
  const { isSuperAdmin, user: me } = useAuth();
  const [logins, setLogins] = useState([]);
  const [pwFor, setPwFor] = useState(null);
  const [editing, setEditing] = useState(null);
  const [users, setUsers] = useState(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);

  function load() {
    api.get("/admin/users", { params: { search, page, limit: 10 } }).then((res) => {
      setUsers(res.data.users);
      setPages(res.data.pages);
    });
  }

  useEffect(load, [page]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    setPage(1);
    load();
  }

  async function toggleDisable(id) {
    try {
      await api.patch(`/admin/users/${id}/toggle-disable`);
      toast.success("Updated.");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not update user.");
    }
  }

  async function savePassword(value) {
    try {
      const res = await api.post(`/admin/users/${pwFor._id}/password`, { password: value });
      setLogins((l) => [{ name: pwFor.name, email: pwFor.email, candidateId: pwFor.candidateId || "", password: res.data.password }, ...l]);
      setPwFor(null);
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not set the password.");
    }
  }

  async function saveEdit(form) {
    try {
      await api.patch(`/people/${editing._id}`, form);
      toast.success("Saved.");
      setEditing(null);
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not save.");
    }
  }

  async function removeUser(u) {
    if (!window.confirm(`Delete ${u.name} (${u.email})? This can't be undone.`)) return;
    try {
      await api.delete(`/people/${u._id}`);
      toast.success("Deleted.");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not delete.");
    }
  }

  async function changeRole(id, role) {
    try {
      await api.patch(`/admin/users/${id}/role`, { role });
      toast.success("Role changed.");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not change the role.");
    }
  }

  if (!users) return <Loader label="Loading users..." />;

  return (
    <div>
      {isSuperAdmin && <NewStaff onDone={(row) => { setLogins((l) => [row, ...l]); load(); }} />}
      <CredentialsPanel rows={logins} onClose={() => setLogins([])} />
      {editing && <EditPersonDialog person={{ ...editing, id: editing._id }} roles={isSuperAdmin ? ["super_admin", "admin", "trainer", "candidate"] : ["trainer", "candidate"]} onSave={saveEdit} onCancel={() => setEditing(null)} />}
      {pwFor && <SetPasswordDialog who={`${pwFor.name} (${pwFor.email})`} onSave={savePassword} onCancel={() => setPwFor(null)} />}
      <form onSubmit={handleSearchSubmit} className="mb-4 flex gap-3">
        <input placeholder="Search by name or email..." className="input-field max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn-secondary">Search</button>
      </form>

      <ThreeDCard flat className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-100 bg-white/60 text-xs uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-5 py-3">Name</th>
              <th className="px-5 py-3">Email</th>
              <th className="px-5 py-3">Role</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Joined</th>
              <th className="px-5 py-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u._id} className="border-b border-slate-50 last:border-0">
                <td className="px-5 py-3 font-medium text-slate-700">{u.name}</td>
                <td className="px-5 py-3 text-slate-500">{u.releasedEmail ? `${u.releasedEmail} (released)` : u.email}</td>
                <td className="px-5 py-3">
                  {isSuperAdmin && u._id !== me?.id && !u.released ? (
                    <select value={u.role} onChange={(e) => changeRole(u._id, e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs">
                      <option value="super_admin">Super Admin</option>
                      <option value="admin">Admin</option>
                      <option value="trainer">Trainer</option>
                      <option value="candidate">Candidate</option>
                    </select>
                  ) : (
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${u.role === "super_admin" ? "bg-amber-100 text-amber-700" : u.role === "admin" ? "bg-brand-100 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
                      {roleLabel(u.role)}
                    </span>
                  )}
                  {u.candidateId && <span className="ml-2 font-mono text-[10px] text-slate-400">{u.candidateId}</span>}
                </td>
                <td className="px-5 py-3">
                  {u.released ? (
                    <span className="text-xs font-semibold text-slate-400">Released</span>
                  ) : u.isDisabled ? (
                    <span className="text-xs font-semibold text-rose-500">Disabled</span>
                  ) : (
                    <span className="text-xs font-semibold text-emerald-600">Active</span>
                  )}
                </td>
                <td className="px-5 py-3 text-slate-400">{new Date(u.createdAt).toLocaleDateString()}</td>
                <td className="px-5 py-3">
                  {u.role !== "super_admin" && !u.released && (u.role !== "admin" || isSuperAdmin) && u._id !== me?.id && (
                    <button onClick={() => toggleDisable(u._id)} className="text-xs font-semibold text-brand-600 hover:underline">
                      {u.isDisabled ? "Enable" : "Disable"}
                    </button>
                  )}
                  {u._id !== me?.id && !u.released && (isSuperAdmin || (u.role !== "admin" && u.role !== "super_admin")) && (
                    <button onClick={() => setEditing(u)} className="ml-3 text-xs font-semibold text-brand-600 hover:underline">Edit</button>
                  )}
                  {u._id !== me?.id && !u.released && (isSuperAdmin || (u.role !== "admin" && u.role !== "super_admin")) && (
                    <button onClick={() => removeUser(u)} className="ml-3 text-xs font-semibold text-rose-600 hover:underline">Delete</button>
                  )}
                  {isSuperAdmin && u._id !== me?.id && !u.released && (
                    <button onClick={() => setPwFor(u)} className="ml-3 text-xs font-semibold text-brand-600 hover:underline">
                      Set password
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ThreeDCard>

      {pages > 1 && (
        <div className="mt-6 flex justify-center gap-2">
          {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
            <button
              key={p}
              onClick={() => setPage(p)}
              className={`h-9 w-9 rounded-lg text-sm font-semibold ${p === page ? "bg-brand-600 text-white" : "bg-white text-slate-500 hover:bg-brand-50"}`}
            >
              {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
