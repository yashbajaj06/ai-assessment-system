import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/auth/forgot-password", { email });
      setSent(true);
    } catch (err) {
      toast.error(err.friendlyMessage || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20">
      <ThreeDCard className="w-full p-8">
        <h1 className="section-title mb-2 text-center">Forgot your password?</h1>
        <p className="mb-6 text-center text-sm text-slate-500">
          Enter your email and we'll send you a link to reset it.
        </p>

        {sent ? (
          <p className="rounded-lg bg-emerald-50 px-4 py-3 text-center text-sm text-emerald-700">
            If an account exists for that email, a reset link is on its way. Check your inbox (and the server
            console, if this is running without email configured).
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="email"
              required
              placeholder="Email"
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button disabled={busy} className="btn-primary w-full">
              {busy ? "Sending..." : "Send reset link"}
            </button>
          </form>
        )}

        <p className="mt-4 text-center text-sm text-slate-500">
          <Link to="/login" className="font-semibold text-brand-600">Back to log in</Link>
        </p>
      </ThreeDCard>
    </div>
  );
}
