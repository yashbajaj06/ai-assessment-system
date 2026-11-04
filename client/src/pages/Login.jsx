import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";
import ThreeDCard from "../components/ThreeDCard";
import CaptchaField from "../components/CaptchaField";
import PasswordInput from "../components/PasswordInput";
import GoogleButton from "../components/GoogleButton";
import { safeNext, signupPath } from "../utils/redirect";
import { homePath } from "../utils/roles";

export default function Login() {
  const [form, setForm] = useState({ email: "", password: "" });
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const captchaRef = useRef(null);
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"), "");

  const where = (u) => next || homePath(u.role);

  // Someone who is already logged in has no use for this page.
  if (user) return <Navigate to={where(user)} replace />;

  function finish(data) {
    login(data.token, data.user, remember);
    toast.success("Welcome back!");
    navigate(where(data.user), { replace: true });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api.post("/auth/login", {
        email: form.email.trim(),
        password: form.password,
        remember,
        ...captchaRef.current.getPayload(),
      });
      finish(res.data);
    } catch (err) {
      setError(err.friendlyMessage || "Login failed.");
      captchaRef.current.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle(credential) {
    setBusy(true);
    setError("");
    try {
      const res = await api.post("/auth/google", { credential, remember });
      finish(res.data);
    } catch (err) {
      setError(err.friendlyMessage || "Google sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-12 sm:px-6 sm:py-20">
      <ThreeDCard className="w-full p-6 sm:p-8">
        <h1 className="section-title mb-1 text-center">Log in</h1>
        {next && <p className="mb-4 text-center text-xs text-slate-500">Log in to continue where you left off.</p>}
        <div className="mt-4">
          <GoogleButton onCredential={handleGoogle} />
        </div>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate={false}>
          <input
            type="email"
            required
            placeholder="Email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            className="input-field"
            value={form.email}
            onChange={(e) => {
              setForm({ ...form, email: e.target.value });
              setError("");
            }}
          />
          <PasswordInput
            value={form.password}
            onChange={(e) => {
              setForm({ ...form, password: e.target.value });
              setError("");
            }}
          />
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember me on this device
          </label>
          <CaptchaField ref={captchaRef} />
          {error && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600">
              {error}
              {error === "Invalid email or password." && (
                <>
                  {" "}Check both and try again, or <Link to="/forgot-password" className="font-semibold underline">reset your password</Link>.
                </>
              )}
            </p>
          )}
          <button disabled={busy} className="btn-primary w-full">
            {busy ? "Logging in..." : "Log in"}
          </button>
          {!remember && <p className="text-center text-[11px] text-slate-400">You'll be logged out when you close the browser.</p>}
        </form>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link to="/forgot-password" className="font-semibold text-brand-600">Forgot password?</Link>
          <p className="text-slate-500">
            No account? <Link to={signupPath(next)} className="font-semibold text-brand-600">Sign up</Link>
          </p>
        </div>
      </ThreeDCard>
    </div>
  );
}
