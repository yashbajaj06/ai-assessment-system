import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// For the parts of the admin area only the Super Admin may use.
export default function SuperOnly({ children }) {
  const { isSuperAdmin, loading } = useAuth();
  if (loading) return null;
  return isSuperAdmin ? children : <Navigate to="/admin" replace />;
}
