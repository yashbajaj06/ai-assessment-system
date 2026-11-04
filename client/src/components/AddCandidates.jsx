import { useState } from "react";
import toast from "react-hot-toast";
import api from "../api/axios";

// Reads lines like "Asha Rao, asha@example.com" (a comma, a tab or a semicolon between them).
export function parseCandidateLines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[,\t;]/).map((p) => p.trim()).filter(Boolean);
      const emailAt = parts.findIndex((p) => p.includes("@"));
      if (emailAt === -1) return { name: parts[0] || "", email: "" };
      const email = parts[emailAt];
      const name = parts.filter((_, i) => i !== emailAt).join(" ") || email.split("@")[0];
      return { name, email };
    });
}

// Add one or many candidates. `batchId` puts them straight into a batch.
export default function AddCandidates({ batchId, role = "candidate", label = "New candidates", onDone }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);
  const [emailLogins, setEmailLogins] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const rows = parseCandidateLines(text);
    if (rows.length === 0) return toast.error("Add at least one candidate.");
    setBusy(true);
    setProblems([]);
    try {
      const res = await api.post("/people/bulk", { rows, role, batchId, emailLogins });
      const ok = res.data.results.filter((r) => r.ok);
      const bad = res.data.results.filter((r) => !r.ok);
      setProblems(bad);
      if (ok.length) toast.success(`${ok.length} account${ok.length === 1 ? "" : "s"} created.`);
      if (emailLogins && ok.length) {
        const mailed = ok.filter((r) => r.emailed).length;
        toast(mailed === ok.length ? "Logins emailed." : `${mailed} of ${ok.length} logins emailed. Email may not be set up; use the saved list below.`);
      }
      if (bad.length === 0) setText("");
      else setText(bad.map((b) => b.email).join("\n"));
      onDone(ok);
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not create the candidates.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-sm font-semibold text-slate-700">{label}</label>
      <textarea
        rows={5}
        className="input-field font-mono text-xs"
        placeholder={"One per line: name, email\nAsha Rao, asha@example.com\nBen Carter, ben@example.com"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <p className="text-xs text-slate-400">Each person gets a password (and candidates a unique ID). They log in with their email and that password.</p>
      <label className="flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={emailLogins} onChange={(e) => setEmailLogins(e.target.checked)} />
        Email each person their login (needs email set up on the server)
      </label>
      {problems.length > 0 && (
        <ul className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">
          {problems.map((p, i) => (
            <li key={i}>
              {p.email || "(no email)"}: {p.message}
            </li>
          ))}
        </ul>
      )}
      <button disabled={busy} className="btn-primary text-sm">{busy ? "Creating..." : "Create candidates"}</button>
    </form>
  );
}
