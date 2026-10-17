import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";
import { ReviewList } from "../components/AttemptResult";
import MarksheetButtons from "../components/MarksheetButtons";

// A student's own past attempts and marks. Nothing from other students.
export default function MyAttempts() {
  const [attempts, setAttempts] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState({});

  useEffect(() => {
    api
      .get("/my-attempts")
      .then((res) => setAttempts(res.data.attempts))
      .catch((err) => toast.error(err.friendlyMessage || "Could not load your attempts."));
  }, []);

  async function toggle(a) {
    if (openId === a._id) return setOpenId(null);
    setOpenId(a._id);
    if (detail[a._id]) return;
    try {
      const res = await api.get(`/my-attempts/${a._id}`);
      setDetail((d) => ({ ...d, [a._id]: res.data }));
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not load this attempt.");
    }
  }

  if (!attempts) return <Loader label="Loading your attempts..." />;

  return (
    <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <h1 className="section-title mb-1">My attempts</h1>
      <p className="mb-8 text-sm text-slate-500">Assessments you took while logged in, with your marks.</p>

      {attempts.length === 0 ? (
        <ThreeDCard className="p-10 text-center text-slate-500">
          You haven't taken any assessment while logged in yet. Open a link your teacher shared with you.
        </ThreeDCard>
      ) : (
        <div className="space-y-4">
          {attempts.map((a) => {
            const d = detail[a._id];
            return (
              <ThreeDCard key={a._id} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-800">{a.topic}</h3>
                    <p className="text-xs text-slate-400">{new Date(a.submittedAt).toLocaleString()}</p>
                  </div>
                  {a.resultsPending ? (
                    <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">Result not published yet</span>
                  ) : (
                    <div className="text-right">
                      <p className="text-xl font-extrabold text-brand-600">
                        {a.score}<span className="text-sm font-semibold text-slate-400"> / {a.totalMarks}</span>
                      </p>
                      <p className="text-xs text-slate-500">{a.percentage}%</p>
                    </div>
                  )}
                </div>
                {a.resultsPending && (
                  <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    Submitted. Your teacher is still checking your paper. Your marks appear here once they publish the result.
                  </p>
                )}
                {!a.resultsPending && (
                  <MarksheetButtons small className="mt-3" pdfUrl={`/my-attempts/${a._id}/marksheet.pdf`} filename={`marksheet-${a.topic.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}.pdf`} />
                )}
                {a.reviewAvailable && (
                  <button onClick={() => toggle(a)} className="ml-3 mt-3 text-xs font-semibold text-brand-600 hover:underline">
                    {openId === a._id ? "Hide answers" : "View answers"}
                  </button>
                )}
                {openId === a._id && (d ? d.review && <ReviewList review={d.review} /> : <p className="mt-3 text-sm text-slate-400">Loading...</p>)}
              </ThreeDCard>
            );
          })}
        </div>
      )}
      <Link to="/" className="mt-8 block text-center text-xs text-slate-400 hover:underline">Back to home</Link>
    </div>
  );
}
