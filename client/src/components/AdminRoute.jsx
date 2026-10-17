import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { loginPath } from "../utils/redirect";

export default function AdminRoute({ children }) {
  const { user, loading, isAdmin } = useAuth();
  const location = useLocation();
  if (loading) return null;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  if (!isAdmin) return <Navigate to="/" replace />;
  return children;
}
