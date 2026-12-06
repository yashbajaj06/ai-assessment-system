import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// What each kind of account sees. A candidate gets two links and nothing else.
function NavLinks({ user, isAdmin, isCandidate, linkClass, mobile }) {
  if (isCandidate) {
    return (
      <>
        <NavLink to="/my" className={linkClass}>Assessments</NavLink>
        <NavLink to="/my-attempts" className={linkClass}>Result</NavLink>
        {mobile && <NavLink to="/profile" className={linkClass}>Profile</NavLink>}
      </>
    );
  }
  return (
    <>
      <NavLink to="/generate" className={linkClass}>Generate</NavLink>
      <NavLink to="/build" className={linkClass}>Build Your Own</NavLink>
      {user && <NavLink to="/history" className={linkClass}>History</NavLink>}
      {user && <NavLink to="/batches" className={linkClass}>Batches</NavLink>}
      {user && <NavLink to="/candidates" className={linkClass}>{isAdmin ? "People" : "Candidates"}</NavLink>}
      {user && <NavLink to="/my-attempts" className={linkClass}>My attempts</NavLink>}
      {mobile && user && <NavLink to="/profile" className={linkClass}>Profile</NavLink>}
      {isAdmin && <NavLink to="/admin" className={linkClass}>Admin</NavLink>}
    </>
  );
}

export default function Navbar() {
  const { user, logout, isAdmin, isCandidate } = useAuth();
  const navigate = useNavigate();
  // On an assessment link the only thing to do is solve the test: no app links, no sign-up.
  const { pathname } = useLocation();
  const solving = pathname.startsWith("/attempt/");
  const askToChange = !!user?.mustChangePassword && !solving && pathname !== "/profile";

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

        <nav className={`${solving ? "hidden" : "hidden md:flex"} items-center gap-6`}>
          <NavLinks user={user} isAdmin={isAdmin} isCandidate={isCandidate} linkClass={linkClass} />
        </nav>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <Link to="/profile" className="hidden text-sm font-medium text-slate-500 hover:text-brand-600 sm:inline">
                Hi, {user.name?.split(" ")[0]}
              </Link>
              {!solving && (
                <Link to="/profile#password" className="hidden whitespace-nowrap text-sm font-medium text-slate-500 hover:text-brand-600 sm:inline">
                  Change password
                </Link>
              )}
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
              {!solving && <Link to="/signup" className="btn-primary whitespace-nowrap !px-3 !py-2 sm:!px-4">Sign up</Link>}
            </>
          )}
        </div>
      </div>

      {askToChange && (
        <div className="border-t border-amber-100 bg-amber-50 px-6 py-2 text-center text-sm text-amber-800">
          Your password was set by someone else. <Link to="/profile#password" className="font-semibold underline">Change it now</Link> so only you know it.
        </div>
      )}

      {/* On phones the links above are hidden, so they get their own scrollable row. */}
      <nav className={`${solving ? "hidden" : "flex md:hidden"} items-center gap-5 overflow-x-auto whitespace-nowrap border-t border-slate-100 px-6 py-2`} aria-label="Main">
        <NavLinks user={user} isAdmin={isAdmin} isCandidate={isCandidate} linkClass={linkClass} mobile />
      </nav>
    </header>
  );
}
