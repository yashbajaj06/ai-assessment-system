import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import api from "../../api/axios";
import ThreeDCard from "../../components/ThreeDCard";
import Loader from "../../components/Loader";

export default function AdminSettings() {
  const [defaults, setDefaults] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/admin/settings").then((res) => setDefaults(res.data.defaults));
  }, []);

  const [busyBackup, setBusyBackup] = useState(false);

  async function downloadBackup() {
    setBusyBackup(true);
    try {
      const res = await api.get("/admin/backup", { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `db-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      let message = err.friendlyMessage || "Backup download failed.";
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed.message) message = parsed.message;
        } catch {
          // not JSON - keep the fallback message
        }
      }
      toast.error(message);
    } finally {
      setBusyBackup(false);
    }
  }

  if (!defaults) return <Loader label="Loading platform settings..." />;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.put("/admin/settings", defaults);
      setDefaults(res.data.defaults);
      toast.success("Platform defaults updated.");
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not update settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
    <ThreeDCard className="p-7">
      <h2 className="mb-1 font-bold text-slate-800">Platform-wide limits</h2>
      <p className="mb-4 text-sm text-slate-500">
        Saved to the database and applied to everyone, guests included, the next time they generate or build a paper.
        Questions can't go above 150 per request.
      </p>
      <form onSubmit={save} className="space-y-5">
        <div>
          <label className="mb-1 block text-sm font-semibold text-slate-700">Max questions per request</label>
          <input
            type="number"
            min="1"
            max="150"
            className="input-field"
            value={defaults.maxQuestionsPerRequest}
            onChange={(e) => setDefaults({ ...defaults, maxQuestionsPerRequest: Number(e.target.value) })}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold text-slate-700">Max sections per request</label>
          <input
            type="number"
            min="1"
            max="20"
            className="input-field"
            value={defaults.maxSectionsPerRequest}
            onChange={(e) => setDefaults({ ...defaults, maxSectionsPerRequest: Number(e.target.value) })}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold text-slate-700">Allowed categories</label>
          <div className="flex flex-wrap gap-3">
            {["technical", "non-technical"].map((cat) => (
              <label key={cat} className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={defaults.allowedCategories.includes(cat)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...defaults.allowedCategories, cat]
                      : defaults.allowedCategories.filter((c) => c !== cat);
                    setDefaults({ ...defaults, allowedCategories: next });
                  }}
                />
                {cat}
              </label>
            ))}
          </div>
        </div>

        <button disabled={busy} className="btn-primary">
          {busy ? "Saving..." : "Save defaults"}
        </button>
      </form>
    </ThreeDCard>

    <ThreeDCard className="p-7">
      <h2 className="mb-2 font-bold text-slate-800">Database backup</h2>
      <p className="mb-4 text-sm text-slate-500">
        Downloads the entire current database as a JSON file — every user, assessment, question, and moderation
        log. Keep it somewhere safe; it's the recovery path if the server's data file is ever lost or corrupted.
      </p>
      <button onClick={downloadBackup} disabled={busyBackup} className="btn-secondary">
        {busyBackup ? "Preparing download..." : "Download backup"}
      </button>
    </ThreeDCard>
    </div>
  );
}
