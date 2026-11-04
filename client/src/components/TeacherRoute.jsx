import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { loginPath } from "../utils/redirect";

// For the pages that build and manage assessments. A candidate is sent to
// their own panel. `login` makes the page need an account (guests may use
// some of these pages, such as Generate).
export default function TeacherRoute({ children, login = false }) {
  const { user, loading, isCandidate } = useAuth();
  const location = useLocation();
  if (loading) return null;
  if (isCandidate) return <Navigate to="/my" replace />;
  if (login && !user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  return children;
}
