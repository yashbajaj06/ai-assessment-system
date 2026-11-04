import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import ShareSettingsPanel from "../components/ShareSettingsPanel";
import Loader from "../components/Loader";
import { saveBlob, blobErrorMessage, slugifyFilename } from "../utils/download";

export default function History() {
  const [assessments, setAssessments] = useState(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [expandedId, setExpandedId] = useState(null);
  const navigate = useNavigate();

  function load() {
    api
      .get("/assessments/history", { params: { search, category, page, limit: 9 } })
      .then((res) => {
        setAssessments(res.data.assessments);
        setPages(res.data.pages);
      })
      .catch(() => toast.error("Could not load history."));
  }

  useEffect(load, [page]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    setPage(1);
    load();
  }

  async function viewAndExport(id) {
    try {
      const res = await api.get(`/assessments/${id}`);
      const a = res.data.assessment;
      const preview = {
        mode: a.mode,
        topic: a.topic,
        category: a.category,
        sections: a.sections,
        totalQuestions: a.totalQuestions,
        totalMarks: a.totalMarks,
        totalDurationMinutes: a.totalDurationMinutes,
        negativeMarking: a.negativeMarking,
        includeAnswerKey: a.includeAnswerKey,
        branding: a.branding,
        questions: a.questions,
      };
      sessionStorage.setItem("aas_preview", JSON.stringify(preview));
      navigate("/preview");
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not open this assessment.");
    }
  }

  // Downloads the copy stored when the assessment was saved (rebuilt by the
  // server if it was ever lost).
  async function downloadStored(a, format) {
    try {
      const res = await api.get(`/assessments/${a._id}/files/${format}`, { responseType: "blob" });
      saveBlob(res.data, `${slugifyFilename(a.topic)}.${format}`);
    } catch (err) {
      toast.error(await blobErrorMessage(err, "Download failed."));
    }
  }

  async function remove(id) {
    if (!window.confirm("Delete this assessment permanently?")) return;
    try {
      await api.delete(`/assessments/${id}`);
      toast.success("Deleted.");
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Delete failed.");
    }
  }

  if (!assessments) return <Loader label="Loading your assessments..." />;

  return (
    <div className="mx-auto max-w-5xl px-6 py-14">
      <h1 className="section-title mb-6">Your assessments</h1>

      <form onSubmit={handleSearchSubmit} className="mb-8 flex flex-wrap gap-3">
        <input
          placeholder="Search by topic..."
          className="input-field max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="input-field max-w-[180px]" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          <option value="technical">Technical</option>
          <option value="non-technical">Non-Technical</option>
        </select>
        <button className="btn-secondary">Search</button>
      </form>

      {assessments.length === 0 ? (
        <ThreeDCard flat className="p-10 text-center text-slate-500">
          No assessments found.{" "}
          <Link to="/generate" className="font-semibold text-brand-600">Generate your first one</Link>.
        </ThreeDCard>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {assessments.map((a) => (
              <ThreeDCard flat key={a._id} className="p-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="font-bold text-slate-800">{a.topic}</h3>
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                    {a.mode}
                  </span>
                </div>
                <p className="mb-4 text-sm text-slate-500">
                  {a.totalQuestions} questions · {a.category} · {new Date(a.createdAt).toLocaleDateString()}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => viewAndExport(a._id)} className="btn-secondary !py-1.5 !px-3 text-xs">
                    View / Re-export
                  </button>
                  <button onClick={() => downloadStored(a, "pdf")} className="btn-secondary !py-1.5 !px-3 text-xs">
                    PDF
                  </button>
                  <button onClick={() => downloadStored(a, "docx")} className="btn-secondary !py-1.5 !px-3 text-xs">
                    DOCX
                  </button>
                  <button
                    onClick={() => setExpandedId(expandedId === a._id ? null : a._id)}
                    className="btn-secondary !py-1.5 !px-3 text-xs"
                  >
                    {expandedId === a._id ? "Hide share settings" : "Share settings"}
                  </button>
                  {a.isShareable && (
                    <Link to={`/history/${a._id}/results`} className="btn-secondary !py-1.5 !px-3 text-xs">
                      Results ({a.attemptCount || 0})
                      {a.pendingReviewCount > 0 && (
                        <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-700">
                          {a.pendingReviewCount} to grade
                        </span>
                      )}
                      {a.toFinalizeCount > 0 && (
                        <span className="ml-1.5 rounded-full bg-sky-100 px-1.5 text-[10px] font-bold text-sky-700">
                          {a.toFinalizeCount} to finalize
                        </span>
                      )}
                    </Link>
                  )}
                  {a.isShareable && a.shareSlug && a.showLeaderboard === true && (
                    <Link to={`/attempt/${a.shareSlug}/leaderboard`} className="btn-secondary !py-1.5 !px-3 text-xs">
                      Leaderboard
                    </Link>
                  )}
                  <button onClick={() => remove(a._id)} className="!py-1.5 !px-3 text-xs font-semibold text-rose-500 hover:underline">
                    Delete
                  </button>
                </div>
                {expandedId === a._id && <ShareSettingsPanel assessment={a} onUpdated={() => load()} />}
              </ThreeDCard>
            ))}
          </div>

          {pages > 1 && (
            <div className="mt-8 flex justify-center gap-2">
              {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  className={`h-9 w-9 rounded-lg text-sm font-semibold ${
                    p === page ? "bg-brand-600 text-white" : "bg-white text-slate-500 hover:bg-brand-50"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
