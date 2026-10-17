import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function Navbar() {
  const { user, logout, isAdmin } = useAuth();
  const navigate = useNavigate();

  const linkClass = ({ isActive }) =>
    `text-sm font-medium transition-colors ${isActive ? "text-brand-700" : "text-slate-500 hover:text-brand-600"}`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-100/80 bg-white/70 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <Link to="/" className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white font-bold shadow-soft">
            AI
          </div>
          <span className="text-sm font-extrabold tracking-tight text-slate-800 sm:text-base">Assessment System</span>
        </Link>

        <nav className="hidden items-center gap-6 md:flex">
          <NavLink to="/generate" className={linkClass}>Generate</NavLink>
          <NavLink to="/build" className={linkClass}>Build Your Own</NavLink>
          {user && <NavLink to="/history" className={linkClass}>History</NavLink>}
          {user && <NavLink to="/my-attempts" className={linkClass}>My attempts</NavLink>}
          {isAdmin && <NavLink to="/admin" className={linkClass}>Admin</NavLink>}
        </nav>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <Link to="/profile" className="hidden text-sm font-medium text-slate-500 hover:text-brand-600 sm:inline">
                Hi, {user.name?.split(" ")[0]}
              </Link>
              <button
                onClick={() => {
                  logout();
                  navigate("/");
                }}
                className="btn-secondary whitespace-nowrap !px-3 !py-2 sm:!px-4"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn-secondary whitespace-nowrap !px-3 !py-2 sm:!px-4">Log in</Link>
              <Link to="/signup" className="btn-primary whitespace-nowrap !px-3 !py-2 sm:!px-4">Sign up</Link>
            </>
          )}
        </div>
      </div>

      {/* On phones the links above are hidden, so they get their own scrollable row. */}
      <nav className="flex items-center gap-5 overflow-x-auto whitespace-nowrap border-t border-slate-100 px-6 py-2 md:hidden" aria-label="Main">
        <NavLink to="/generate" className={linkClass}>Generate</NavLink>
        <NavLink to="/build" className={linkClass}>Build Your Own</NavLink>
        {user && <NavLink to="/history" className={linkClass}>History</NavLink>}
        {user && <NavLink to="/my-attempts" className={linkClass}>My attempts</NavLink>}
        {user && <NavLink to="/profile" className={linkClass}>Profile</NavLink>}
        {isAdmin && <NavLink to="/admin" className={linkClass}>Admin</NavLink>}
      </nav>
    </header>
  );
}
