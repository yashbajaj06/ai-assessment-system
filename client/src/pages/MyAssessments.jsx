import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";
import { useAuth } from "../context/AuthContext";

function Status({ a }) {
  if (a.attempt) {
    return a.attempt.resultReady ? (
      <Link to="/my-attempts" className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Result ready</Link>
    ) : (
      <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">Submitted, awaiting result</span>
    );
  }
  if (a.status === "not_started") return <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">Not open yet</span>;
  if (a.status === "closed") return <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-600">Closed</span>;
  return null;
}

// The candidate's home: the assessments given to them, and nothing else.
export default function MyAssessments() {
  const { user } = useAuth();
  const [items, setItems] = useState(null);

  useEffect(() => {
    api
      .get("/my-assignments")
      .then((res) => setItems(res.data.assignments))
      .catch((err) => toast.error(err.friendlyMessage || "Could not load your assessments."));
  }, []);

  if (!items) return <Loader label="Loading your assessments..." />;

  return (
    <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <h1 className="section-title mb-1">Your assessments</h1>
      <p className="mb-8 text-sm text-slate-500">
        {user.name}
        {user.candidateId && <span className="ml-2 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">{user.candidateId}</span>}
      </p>

      {items.length === 0 ? (
        <ThreeDCard flat className="p-10 text-center text-slate-500">Nothing has been given to you yet. Your trainer will assign an assessment to your batch.</ThreeDCard>
      ) : (
        <div className="space-y-4">
          {items.map((a) => {
            const canStart = !a.attempt && a.status === "open";
            return (
              <ThreeDCard flat key={a.assessmentId} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-800">{a.topic}</h3>
                    <p className="text-xs text-slate-400">
                      {a.batch} · {a.totalQuestions} questions{a.durationMinutes > 0 ? ` · ${a.durationMinutes} min` : ""}
                    </p>
                    {a.schedule?.endsAt && a.status === "open" && (
                      <p className="mt-1 text-xs text-amber-700">Closes {new Date(a.schedule.endsAt).toLocaleString()}</p>
                    )}
                    {a.schedule?.startsAt && a.status === "not_started" && (
                      <p className="mt-1 text-xs text-slate-500">Opens {new Date(a.schedule.startsAt).toLocaleString()}</p>
                    )}
                  </div>
                  {canStart ? (
                    <Link to={`/attempt/${a.slug}`} className="btn-primary !py-2 text-sm">Start</Link>
                  ) : (
                    <Status a={a} />
                  )}
                </div>
              </ThreeDCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
