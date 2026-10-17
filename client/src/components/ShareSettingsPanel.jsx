import { useState } from "react";
import toast from "react-hot-toast";
import api from "../api/axios";

// datetime-local inputs use "YYYY-MM-DDTHH:mm" with no timezone; convert
// to/from a real ISO string for the API.
function toLocalInputValue(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ShareSettingsPanel({ assessment, onUpdated }) {
  const [form, setForm] = useState({
    oneAttemptPerEmail: assessment.security?.oneAttemptPerEmail || false,
    accessCode: assessment.security?.accessCode || "",
    startsAt: toLocalInputValue(assessment.schedule?.startsAt),
    endsAt: toLocalInputValue(assessment.schedule?.endsAt),
    showReview: assessment.showReview !== false,
    showLeaderboard: assessment.showLeaderboard === true,
    shuffleQuestions: assessment.security?.shuffleQuestions === true,
    trackTabSwitches: assessment.security?.trackTabSwitches !== false,
    emailMarksheet: assessment.emailMarksheet === true,
  });
  const [link, setLink] = useState(assessment.shareSlug ? `${window.location.origin}/attempt/${assessment.shareSlug}` : "");
  const [busy, setBusy] = useState(false);

  async function saveAndGetLink() {
    setBusy(true);
    try {
      const res = await api.post(`/assessments/${assessment._id}/share`, {
        oneAttemptPerEmail: form.oneAttemptPerEmail,
        accessCode: form.accessCode,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
        showReview: form.showReview,
        showLeaderboard: form.showLeaderboard,
        shuffleQuestions: form.shuffleQuestions,
        trackTabSwitches: form.trackTabSwitches,
        emailMarksheet: form.emailMarksheet,
      });
      const newLink = `${window.location.origin}/attempt/${res.data.shareSlug}`;
      setLink(newLink);
      onUpdated?.(res.data.shareSlug);
      toast.success("Share link ready.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not update share settings.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(link);
    toast.success("Link copied to clipboard!");
  }

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-white/70 p-4">
      <div className="flex items-center gap-2">
        <input
          id={`oae-${assessment._id}`}
          type="checkbox"
          checked={form.oneAttemptPerEmail}
          onChange={(e) => setForm({ ...form, oneAttemptPerEmail: e.target.checked })}
        />
        <label htmlFor={`oae-${assessment._id}`} className="text-xs font-medium text-slate-600">
          One attempt per email
        </label>
      </div>

      <div>
        <div className="flex items-center gap-2">
          <input
            id={`sr-${assessment._id}`}
            type="checkbox"
            checked={form.showReview}
            onChange={(e) => setForm({ ...form, showReview: e.target.checked })}
          />
          <label htmlFor={`sr-${assessment._id}`} className="text-xs font-medium text-slate-600">
            Show students their answers and the correct answers after submitting
          </label>
        </div>
        {form.showReview && (
          <p className="mt-1 text-[11px] text-amber-700">
            Students who finish early can pass the answers on. Turn this off if the link is still open for others.
          </p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <input
          id={`lb-${assessment._id}`}
          type="checkbox"
          checked={form.showLeaderboard}
          onChange={(e) => setForm({ ...form, showLeaderboard: e.target.checked })}
        />
        <label htmlFor={`lb-${assessment._id}`} className="text-xs font-medium text-slate-600">
          Show a public leaderboard (names and scores of all students). Off = each student sees only their own marks.
        </label>
      </div>

      <div className="flex items-center gap-2">
        <input
          id={`sq-${assessment._id}`}
          type="checkbox"
          checked={form.shuffleQuestions}
          onChange={(e) => setForm({ ...form, shuffleQuestions: e.target.checked })}
        />
        <label htmlFor={`sq-${assessment._id}`} className="text-xs font-medium text-slate-600">
          Shuffle the order of questions for each student
        </label>
      </div>

      <div>
        <div className="flex items-center gap-2">
          <input
            id={`em-${assessment._id}`}
            type="checkbox"
            checked={form.emailMarksheet}
            onChange={(e) => setForm({ ...form, emailMarksheet: e.target.checked })}
          />
          <label htmlFor={`em-${assessment._id}`} className="text-xs font-medium text-slate-600">
            Email every student a marksheet (PDF) when I finalize their result
          </label>
        </div>
        <p className="mt-1 text-[11px] text-slate-400">Sent to the email the student typed in, only after you finalize. Needs SMTP to be set up on the server.</p>
      </div>

      <div>
        <div className="flex items-center gap-2">
          <input
            id={`ts-${assessment._id}`}
            type="checkbox"
            checked={form.trackTabSwitches}
            onChange={(e) => setForm({ ...form, trackTabSwitches: e.target.checked })}
          />
          <label htmlFor={`ts-${assessment._id}`} className="text-xs font-medium text-slate-600">
            Count how often a student leaves the tab during the attempt
          </label>
        </div>
        <p className="mt-1 text-[11px] text-slate-400">
          This is a signal, not proof: it comes from the student's browser and can be bypassed. Students are told it is on.
        </p>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-500">Access code (optional)</label>
        <input
          placeholder="Leave blank for no code"
          className="input-field !py-1.5 text-sm"
          value={form.accessCode}
          onChange={(e) => setForm({ ...form, accessCode: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">Opens at (optional)</label>
          <input
            type="datetime-local"
            className="input-field !py-1.5 text-sm"
            value={form.startsAt}
            onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">Closes at (optional)</label>
          <input
            type="datetime-local"
            className="input-field !py-1.5 text-sm"
            value={form.endsAt}
            onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
          />
        </div>
      </div>

      <button onClick={saveAndGetLink} disabled={busy} className="btn-primary !py-1.5 !px-3 text-xs">
        {busy ? "Saving..." : link ? "Update link & settings" : "Generate link"}
      </button>

      {link && (
        <div className="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">
          <span className="truncate">{link}</span>
          <button onClick={copyLink} className="ml-auto shrink-0 font-semibold text-brand-600 hover:underline">
            Copy
          </button>
        </div>
      )}
    </div>
  );
}
