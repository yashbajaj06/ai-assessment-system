import { useState } from "react";
import { useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import { replaceToken } from "../utils/session";
import { useAuth } from "../context/AuthContext";

// Shown once, in the middle of the screen, the first time someone logs in to an
// account that another person created for them. Closing it (or changing the
// password) means it never comes back; the Profile page always keeps the form.
export default function PasswordPrompt() {
  const { user, setUser } = useAuth();
  const { pathname } = useLocation();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);

  if (!user || !user.mustChangePassword || hidden || pathname.startsWith("/attempt/")) return null;

  async function close() {
    setHidden(true);
    try {
      await api.post("/auth/me/password-prompt-seen");
    } catch {
      // The box is closed for this visit either way.
    }
    setUser((u) => (u ? { ...u, mustChangePassword: false } : u));
  }

  async function submit(e) {
    e.preventDefault();
    if (form.newPassword !== form.confirm) {
      toast.error("The two new passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.patch("/auth/me/password", { currentPassword: form.currentPassword, newPassword: form.newPassword });
      if (res.data.token) replaceToken(res.data.token);
      setHidden(true);
      setUser((u) => (u ? { ...u, mustChangePassword: false } : u));
      toast.success("Password changed.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Password change failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4" role="dialog" aria-modal="true" aria-labelledby="pp-title">
      <div className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <button type="button" onClick={close} aria-label="Close" className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          &times;
        </button>
        <h2 id="pp-title" className="pr-8 text-lg font-bold text-slate-800">Change your password</h2>
        <p className="mt-1 text-sm text-slate-500">Your account was created for you, so someone else knows this password. Choose one only you know.</p>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <input
            type="password"
            required
            autoComplete="current-password"
            placeholder="Current password (the one you were given)"
            className="input-field"
            value={form.currentPassword}
            onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
          />
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="New password (at least 8 characters)"
            className="input-field"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
          />
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="Type the new password again"
            className="input-field"
            value={form.confirm}
            onChange={(e) => setForm({ ...form, confirm: e.target.value })}
          />
          <div className="flex items-center gap-3 pt-1">
            <button disabled={busy} className="btn-primary">{busy ? "Saving..." : "Change password"}</button>
            <button type="button" onClick={close} className="text-sm font-semibold text-slate-500 hover:text-slate-700">Not now</button>
          </div>
        </form>
      </div>
    </div>
  );
}
