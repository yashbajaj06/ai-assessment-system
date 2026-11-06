import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";
import AddCandidates from "../components/AddCandidates";
import CredentialsPanel from "../components/CredentialsPanel";
import { saveBlob } from "../utils/download";
import { ROLE_LABELS } from "../utils/roles";

const STATUS = { open: "Open", not_started: "Not open yet", closed: "Closed" };

export default function BatchDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [batch, setBatch] = useState(null);
  const [everyone, setEveryone] = useState([]); // all this trainer's candidates
  const [papers, setPapers] = useState([]); // this trainer's saved assessments
  const [pick, setPick] = useState([]);
  const [paperId, setPaperId] = useState("");
  const [logins, setLogins] = useState([]);
  const [results, setResults] = useState(null);

  const load = useCallback(() => {
    api
      .get(`/batches/${id}`)
      .then((res) => setBatch(res.data))
      .catch(() => {
        toast.error("Batch not found.");
        navigate("/batches", { replace: true });
      });
    api.get(`/batches/${id}/results`).then((res) => setResults(res.data)).catch(() => {});
    api.get("/people").then((res) => setEveryone(res.data.people)).catch(() => {});
    api.get("/assessments/history", { params: { limit: 50 } }).then((res) => setPapers(res.data.assessments || [])).catch(() => {});
  }, [id, navigate]);
  useEffect(load, [load]);

  async function call(fn, okMessage) {
    try {
      await fn();
      if (okMessage) toast.success(okMessage);
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "That didn't work.");
    }
  }

  async function downloadCsv() {
    try {
      const res = await api.get(`/batches/${id}/results.csv`, { responseType: "blob" });
      saveBlob(res.data, `${batch.name.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-results.csv`);
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not download.");
    }
  }

  if (!batch) return <Loader label="Loading batch..." />;

  const inBatch = new Set(batch.candidates.map((c) => c.id));
  const kindRole = batch.memberRole || "candidate";
  const kindWord = ROLE_LABELS[kindRole].toLowerCase();
  const available = everyone.filter((c) => c.role === kindRole && !inBatch.has(c.id) && !c.isDisabled);
  const given = new Set(batch.assessments.map((a) => a.id));
  const unassigned = papers.filter((p) => !given.has(p._id));

  return (
    <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
      <Link to="/batches" className="text-xs font-semibold text-brand-600 hover:underline">All batches</Link>
      <div className="mb-6 mt-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="section-title">{batch.name}</h1>
          <p className="text-sm text-slate-500">{batch.candidates.length} {kindWord}s · {batch.assessments.length} assessments</p>
        </div>
        <button
          onClick={() => window.confirm("Delete this batch? Candidates keep their accounts.") && call(async () => { await api.delete(`/batches/${id}`); navigate("/batches", { replace: true }); })}
          className="text-xs font-semibold text-rose-600 hover:underline"
        >
          Delete batch
        </button>
      </div>

      <CredentialsPanel rows={logins} onClose={() => setLogins([])} />

      <div className="grid gap-6 lg:grid-cols-2">
        <ThreeDCard flat className="p-5">
          <h2 className="mb-3 font-bold text-slate-800">Assessments</h2>
          {batch.assessments.length === 0 ? (
            <p className="mb-3 text-sm text-slate-500">None yet.</p>
          ) : (
            <ul className="mb-4 divide-y divide-slate-100">
              {batch.assessments.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div>
                    <p className="font-semibold text-slate-700">{a.topic}</p>
                    <p className="text-xs text-slate-400">{a.totalQuestions} questions · {STATUS[a.status]} · {a.attempts} submitted</p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-semibold">
                    <Link to={`/history/${a.id}/results`} className="text-brand-600 hover:underline">Results</Link>
                    <button onClick={() => call(() => api.delete(`/batches/${id}/assessments/${a.id}`))} className="text-rose-600 hover:underline">Remove</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <select className="input-field" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
              <option value="">Choose a saved assessment...</option>
              {unassigned.map((p) => (
                <option key={p._id} value={p._id}>{p.topic}</option>
              ))}
            </select>
            <button
              disabled={!paperId}
              onClick={() => call(async () => { await api.post(`/batches/${id}/assessments`, { assessmentId: paperId }); setPaperId(""); }, "Given to this batch.")}
              className="btn-primary whitespace-nowrap text-sm"
            >
              Give
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-400">Once given to a batch, only its candidates can open the assessment, once each.</p>
        </ThreeDCard>

        <ThreeDCard flat className="p-5">
          <h2 className="mb-3 font-bold capitalize text-slate-800">{kindWord}s</h2>
          {batch.candidates.length === 0 ? (
            <p className="mb-3 text-sm text-slate-500">None yet.</p>
          ) : (
            <ul className="mb-4 max-h-64 divide-y divide-slate-100 overflow-auto">
              {batch.candidates.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div>
                    <p className="font-semibold text-slate-700">{c.name}</p>
                    <p className="text-xs text-slate-400">{c.email} · <span className="font-mono">{c.candidateId}</span></p>
                  </div>
                  <button onClick={() => call(() => api.delete(`/batches/${id}/candidates/${c.id}`))} className="text-xs font-semibold text-rose-600 hover:underline">Remove</button>
                </li>
              ))}
            </ul>
          )}

          {available.length > 0 && (
            <div className="mb-5 rounded-xl bg-slate-50 p-3">
              <p className="mb-2 text-xs font-semibold text-slate-600">Add existing {kindWord}s</p>
              <div className="max-h-32 overflow-auto text-sm">
                {available.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 py-0.5">
                    <input type="checkbox" checked={pick.includes(c.id)} onChange={(e) => setPick((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))} />
                    <span>{c.name}</span>
                    <span className="text-xs text-slate-400">{c.email}</span>
                  </label>
                ))}
              </div>
              <button
                disabled={pick.length === 0}
                onClick={() => call(async () => { await api.post(`/batches/${id}/candidates`, { candidateIds: pick }); setPick([]); }, "Added.")}
                className="btn-secondary mt-2 !py-1.5 text-xs"
              >
                Add {pick.length || ""} to batch
              </button>
            </div>
          )}

          <AddCandidates
            batchId={id}
            role={kindRole}
            label={`New ${kindWord}s`}
            onDone={(created) => {
              setLogins((l) => [...created.map((r) => ({ name: r.name, email: r.email, candidateId: r.candidateId, password: r.password })), ...l]);
              load();
            }}
          />
        </ThreeDCard>
      </div>

      {results && results.rows.length > 0 && (
        <ThreeDCard flat className="mt-6 overflow-x-auto p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-800">Results</h2>
              <p className="text-xs text-slate-500">
                {results.counts.notAttempted} not attempted · {results.counts.awaiting} awaiting result · {results.counts.final} final
              </p>
            </div>
            <button onClick={downloadCsv} className="btn-secondary !py-1.5 text-xs">Download CSV</button>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="py-2 pr-4">Candidate</th>
                <th className="py-2 pr-4">Assessment</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Score</th>
              </tr>
            </thead>
            <tbody>
              {[...results.rows].sort((a, b) => (a.status === "Not attempted" ? -1 : 0) - (b.status === "Not attempted" ? -1 : 0)).map((r, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0">
                  <td className="py-2 pr-4">{r.name} <span className="text-xs text-slate-400">{r.candidateId}</span></td>
                  <td className="py-2 pr-4 text-slate-600">{r.assessment}</td>
                  <td className="py-2 pr-4 text-slate-600">{r.status}</td>
                  <td className="py-2">{r.score === null ? "" : `${r.score} / ${r.totalMarks} (${r.percentage}%)`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ThreeDCard>
      )}
    </div>
  );
}
