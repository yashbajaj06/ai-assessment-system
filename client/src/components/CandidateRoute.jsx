import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { loginPath } from "../utils/redirect";

// The candidate's own pages. Anyone else has no use for them.
export default function CandidateRoute({ children }) {
  const { user, loading, isCandidate } = useAuth();
  const location = useLocation();
  if (loading) return null;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  if (!isCandidate) return <Navigate to="/" replace />;
  return children;
}
