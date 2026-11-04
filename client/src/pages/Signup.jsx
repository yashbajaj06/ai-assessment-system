import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";
import ThreeDCard from "../components/ThreeDCard";
import CaptchaField from "../components/CaptchaField";
import PasswordInput from "../components/PasswordInput";
import GoogleButton from "../components/GoogleButton";
import { safeNext, loginPath } from "../utils/redirect";
import { homePath } from "../utils/roles";

export default function Signup() {
  const [form, setForm] = useState({ name: "", email: "", password: "", institute: "" });
  const [busy, setBusy] = useState(false);
  const captchaRef = useRef(null);
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"), "");

  if (user) return <Navigate to={next || "/"} replace />;

  async function handleGoogle(credential) {
    setBusy(true);
    try {
      const res = await api.post("/auth/google", { credential, remember: true });
      login(res.data.token, res.data.user, true);
      toast.success("Welcome!");
      navigate(next || homePath(res.data.user.role), { replace: true });
    } catch (err) {
      toast.error(err.friendlyMessage || "Google sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post("/auth/signup", { ...form, ...captchaRef.current.getPayload() });
      login(res.data.token, res.data.user);
      toast.success("Account created! Check your email to verify your address.");
      navigate(next || "/", { replace: true });
    } catch (err) {
      toast.error(err.friendlyMessage || "Signup failed.");
      captchaRef.current.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-12 sm:px-6 sm:py-20">
      <ThreeDCard className="w-full p-8">
        <h1 className="section-title mb-6 text-center">Create an account</h1>
        <div className="mb-4">
          <GoogleButton onCredential={handleGoogle} text="signup_with" />
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input required placeholder="Full name" autoComplete="name" enterKeyHint="next" className="input-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input type="email" required placeholder="Email" autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" className="input-field" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input placeholder="Institute (optional)" autoComplete="organization" enterKeyHint="next" className="input-field" value={form.institute} onChange={(e) => setForm({ ...form, institute: e.target.value })} />
          <PasswordInput placeholder="Password (min 6 chars)" autoComplete="new-password" enterKeyHint="next" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <CaptchaField ref={captchaRef} />
          <button disabled={busy} className="btn-primary w-full">
            {busy ? "Creating account..." : "Sign up"}
          </button>
        </form>
        <p className="mt-4 text-center text-sm text-slate-500">
          Already have an account? <Link to={loginPath(next)} className="font-semibold text-brand-600">Log in</Link>
        </p>
      </ThreeDCard>
    </div>
  );
}
