import { Navigate, useLocation } from "react-router-dom";
import { loginPath } from "../utils/redirect";
import { useAuth } from "../context/AuthContext";

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return null;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  return children;
}
