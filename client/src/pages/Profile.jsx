import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import api from "../api/axios";
import { replaceToken } from "../utils/session";
import { useAuth } from "../context/AuthContext";
import ThreeDCard from "../components/ThreeDCard";

export default function Profile() {
  const { user, setUser } = useAuth();
  const [form, setForm] = useState({ name: user?.name || "", institute: user?.institute || "" });
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [busyProfile, setBusyProfile] = useState(false);
  const [busyPassword, setBusyPassword] = useState(false);
  const [busyVerify, setBusyVerify] = useState(false);

  useEffect(() => {
    if (window.location.hash === "#password" && user) {
      const el = document.getElementById("password");
      if (el) el.scrollIntoView({ block: "center" });
    }
  }, [user]);

  async function resendVerification() {
    setBusyVerify(true);
    try {
      await api.post("/auth/resend-verification");
      toast.success("Verification email sent — check your inbox.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not send verification email.");
    } finally {
      setBusyVerify(false);
    }
  }

  async function saveProfile(e) {
    e.preventDefault();
    setBusyProfile(true);
    try {
      const res = await api.patch("/auth/me", form);
      setUser((u) => ({ ...u, ...res.data }));
      toast.success("Profile updated.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Update failed.");
    } finally {
      setBusyProfile(false);
    }
  }

  async function savePassword(e) {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirm) {
      toast.error("The two new passwords don't match.");
      return;
    }
    setBusyPassword(true);
    try {
      const res = await api.patch("/auth/me/password", { currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword });
      // Changing the password invalidates every previously issued token
      // (including this tab's) - the server sends back a fresh one so this
      // session keeps working without forcing an immediate re-login.
      if (res.data.token) replaceToken(res.data.token);
      setPwForm({ currentPassword: "", newPassword: "", confirm: "" });
      setUser((u) => ({ ...u, mustChangePassword: false }));
      toast.success("Password changed.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Password change failed.");
    } finally {
      setBusyPassword(false);
    }
  }

  if (!user) return null;

  return (
    <div className="mx-auto max-w-2xl px-6 py-14">
      <h1 className="section-title mb-8">Your profile</h1>

      {!user.isEmailVerified && (
        <ThreeDCard className="mb-6 !bg-amber-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-amber-800">Your email address isn't verified yet.</p>
            <button onClick={resendVerification} disabled={busyVerify} className="btn-secondary !py-1.5 !px-3 text-xs">
              {busyVerify ? "Sending..." : "Resend verification email"}
            </button>
          </div>
        </ThreeDCard>
      )}

      <ThreeDCard className="mb-6 p-7">
        <h2 className="mb-4 font-bold text-slate-800">Account details</h2>
        <form onSubmit={saveProfile} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700">Email</label>
            <input disabled className="input-field opacity-60" value={user.email} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700">Full name</label>
            <input className="input-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-700">Institute (optional)</label>
            <input className="input-field" value={form.institute} onChange={(e) => setForm({ ...form, institute: e.target.value })} />
          </div>
          <button disabled={busyProfile} className="btn-primary">
            {busyProfile ? "Saving..." : "Save changes"}
          </button>
        </form>
      </ThreeDCard>

      <ThreeDCard className="p-7">
        <h2 id="password" className="mb-1 font-bold text-slate-800">Change password</h2>
        {user.mustChangePassword && (
          <p className="mb-4 text-sm text-slate-500">Your password was set by someone else. Type it as the current password and choose one only you know.</p>
        )}
        <form onSubmit={savePassword} className="space-y-4">
          <input
            type="password"
            required
            placeholder="Current password"
            className="input-field"
            value={pwForm.currentPassword}
            onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="New password (at least 8 characters)"
            className="input-field"
            value={pwForm.newPassword}
            onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Type the new password again"
            className="input-field"
            value={pwForm.confirm}
            onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
          />
          <button disabled={busyPassword} className="btn-secondary">
            {busyPassword ? "Updating..." : "Update password"}
          </button>
        </form>
      </ThreeDCard>
    </div>
  );
}
