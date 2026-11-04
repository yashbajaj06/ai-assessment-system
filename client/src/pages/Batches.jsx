import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";

export default function Batches() {
  const [batches, setBatches] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  function load() {
    api
      .get("/batches")
      .then((res) => setBatches(res.data.batches))
      .catch((err) => toast.error(err.friendlyMessage || "Could not load batches."));
  }
  useEffect(load, []);

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/batches", { name });
      setName("");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not create the batch.");
    } finally {
      setBusy(false);
    }
  }

  if (!batches) return <Loader label="Loading batches..." />;

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="section-title">Batches</h1>
          <p className="text-sm text-slate-500">A batch is a group of candidates. Give an assessment to a batch and only those candidates can take it.</p>
        </div>
        <Link to="/candidates" className="btn-secondary text-sm">All candidates</Link>
      </div>

      <form onSubmit={create} className="mb-6 flex gap-3">
        <input className="input-field max-w-xs" placeholder="New batch name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        <button disabled={busy} className="btn-primary text-sm">Create batch</button>
      </form>

      {batches.length === 0 ? (
        <ThreeDCard flat className="p-10 text-center text-slate-500">No batches yet. Create one above.</ThreeDCard>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {batches.map((b) => (
            <Link key={b.id} to={`/batches/${b.id}`}>
              <ThreeDCard flat className="p-5">
                <h3 className="font-bold text-slate-800">{b.name}</h3>
                {b.trainer && <p className="text-xs text-slate-400">Trainer: {b.trainer.name}</p>}
                <p className="mt-3 text-sm text-slate-500">
                  {b.candidateCount} candidate{b.candidateCount === 1 ? "" : "s"} · {b.assessmentCount} assessment{b.assessmentCount === 1 ? "" : "s"}
                </p>
              </ThreeDCard>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
