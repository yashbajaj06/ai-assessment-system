import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

const links = [
  { to: "/admin", label: "Overview", end: true },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/assessments", label: "All Assessments" },
  { to: "/admin/moderation", label: "Question Moderation" },
  { to: "/admin/settings", label: "Settings" },
];

export default function AdminDashboard() {
  const { isSuperAdmin, user } = useAuth();
  const shown = links.filter((l) => isSuperAdmin || l.to !== "/admin/settings");
  return (
    <div className="mx-auto max-w-7xl px-6 py-10">
      <h1 className="section-title mb-6">{isSuperAdmin ? "Super Admin" : "Admin"} Dashboard</h1>
      <div className="mb-8 flex gap-2 overflow-x-auto rounded-2xl bg-white/60 p-1.5 backdrop-blur">
        {shown.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) =>
              `whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition ${
                isActive ? "bg-brand-600 text-white shadow-soft" : "text-slate-500 hover:bg-white"
              }`
            }
          >
            {l.label}
          </NavLink>
        ))}
      </div>
      <Outlet />
    </div>
  );
}
