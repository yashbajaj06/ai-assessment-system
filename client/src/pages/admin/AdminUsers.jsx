import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import api from "../../api/axios";
import ThreeDCard from "../../components/ThreeDCard";
import Loader from "../../components/Loader";

export default function AdminUsers() {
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

  if (!users) return <Loader label="Loading users..." />;

  return (
    <div>
      <form onSubmit={handleSearchSubmit} className="mb-4 flex gap-3">
        <input placeholder="Search by name or email..." className="input-field max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn-secondary">Search</button>
      </form>

      <ThreeDCard className="overflow-x-auto p-0">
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
                <td className="px-5 py-3 text-slate-500">{u.email}</td>
                <td className="px-5 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${u.role === "admin" ? "bg-brand-100 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
                    {u.role}
                  </span>
                </td>
                <td className="px-5 py-3">
                  {u.isDisabled ? (
                    <span className="text-xs font-semibold text-rose-500">Disabled</span>
                  ) : (
                    <span className="text-xs font-semibold text-emerald-600">Active</span>
                  )}
                </td>
                <td className="px-5 py-3 text-slate-400">{new Date(u.createdAt).toLocaleDateString()}</td>
                <td className="px-5 py-3">
                  {u.role !== "admin" && (
                    <button onClick={() => toggleDisable(u._id)} className="text-xs font-semibold text-brand-600 hover:underline">
                      {u.isDisabled ? "Enable" : "Disable"}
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
