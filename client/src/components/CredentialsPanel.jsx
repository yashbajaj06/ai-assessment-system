import toast from "react-hot-toast";

// New passwords are shown here once and never stored in readable form.
// The trainer copies them or saves them as a CSV to hand out.
export default function CredentialsPanel({ rows, onClose }) {
  if (!rows || rows.length === 0) return null;

  const text = rows.map((r) => `${r.name || ""}\t${r.email}\t${r.candidateId || ""}\t${r.password}`).join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText("Name\tEmail\tCandidate ID\tPassword\n" + text);
      toast.success("Copied.");
    } catch {
      toast.error("Could not copy. Select the text and copy it by hand.");
    }
  }

  function saveCsv() {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = ["Name,Email,Candidate ID,Password", ...rows.map((r) => [r.name, r.email, r.candidateId, r.password].map(esc).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "candidate-logins.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-800">Save these logins now. The passwords can't be shown again.</p>
      <p className="mb-3 text-xs text-amber-700">If one is lost, use "Set password" on that person.</p>
      <div className="max-h-56 overflow-auto rounded-lg bg-white">
        <table className="w-full text-left text-xs">
          <thead className="text-slate-400">
            <tr>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Email</th>
              <th className="px-3 py-2">ID</th>
              <th className="px-3 py-2">Password</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.email} className="border-t border-slate-50">
                <td className="px-3 py-1.5">{r.name}</td>
                <td className="px-3 py-1.5">{r.email}</td>
                <td className="px-3 py-1.5 font-mono">{r.candidateId}</td>
                <td className="px-3 py-1.5 font-mono font-semibold">{r.password}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={copy} className="btn-secondary !py-1.5 text-xs">Copy</button>
        <button onClick={saveCsv} className="btn-secondary !py-1.5 text-xs">Download CSV</button>
        <button onClick={onClose} className="btn-secondary !py-1.5 text-xs">I've saved them</button>
      </div>
    </div>
  );
}
