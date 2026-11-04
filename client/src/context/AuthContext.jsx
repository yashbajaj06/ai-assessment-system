import { createContext, useContext, useEffect, useState } from "react";
import api from "../api/axios";
import { getToken, setToken, clearToken } from "../utils/session";
import { isAdminRole, isCandidateRole } from "../utils/roles";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get("/auth/me")
      .then((res) => setUser(res.data))
      .catch(() => {
        clearToken();
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  // remember: keep the login after the browser is closed (the "Remember me" box).
  function login(token, userData, remember = true) {
    setToken(token, remember);
    setUser(userData);
  }

  function logout() {
    clearToken();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{
        user,
        setUser,
        login,
        logout,
        loading,
        isAdmin: isAdminRole(user?.role),
        isSuperAdmin: user?.role === "super_admin",
        isCandidate: isCandidateRole(user?.role),
        // Trainers, admins and the super admin: everyone who builds assessments.
        isTeacher: !!user && !isCandidateRole(user.role),
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
