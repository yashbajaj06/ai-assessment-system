import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../../api/axios";
import ThreeDCard from "../../components/ThreeDCard";
import Loader from "../../components/Loader";

export default function AdminAssessments() {
  const [assessments, setAssessments] = useState(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);

  function load() {
    api
      .get("/admin/assessments", { params: { search, page, limit: 12 } })
      .then((res) => {
        setAssessments(res.data.assessments);
        setPages(res.data.pages);
      })
      .catch((err) => toast.error(err.friendlyMessage || "Could not load assessments."));
  }

  useEffect(load, [page]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    setPage(1);
    load();
  }

  if (!assessments) return <Loader label="Loading all assessments..." />;

  return (
    <div>
      <form onSubmit={handleSearchSubmit} className="mb-4 flex gap-3">
        <input placeholder="Search by topic..." className="input-field max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn-secondary">Search</button>
      </form>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {assessments.map((a) => (
          <ThreeDCard key={a._id} className="p-5">
            <h3 className="mb-1 font-bold text-slate-800">{a.topic}</h3>
            <p className="mb-2 text-xs text-slate-400">by {a.user?.name || "guest"} ({a.user?.email || "n/a"})</p>
            <p className="text-sm text-slate-500">{a.totalQuestions} questions · {a.category} · {a.mode}</p>
            {a.isShareable && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-sm">
                <span className="text-slate-600">
                  <span className="font-semibold text-slate-800">{a.attemptCount}</span> attempt{a.attemptCount === 1 ? "" : "s"}
                  {a.attemptCount > 0 && <> · avg <span className="font-semibold text-slate-800">{a.averagePercentage}%</span></>}
                  {a.pendingReviewCount > 0 && (
                    <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                      {a.pendingReviewCount} to grade
                    </span>
                  )}
                </span>
                <Link to={`/history/${a._id}/results`} className="text-xs font-semibold text-brand-600 hover:underline">
                  View results
                </Link>
              </div>
            )}
          </ThreeDCard>
        ))}
      </div>

      {pages > 1 && (
        <div className="mt-6 flex justify-center gap-2">
          {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
            <button
              key={p}
              onClick={() => setPage(p)}
              className={`h-9 w-9 rounded-lg text-sm font-semibold ${p === page ? "bg-brand-600 text-white" : "bg-white text-slate-500 hover:bg-brand-50"}`}
            >
              {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
