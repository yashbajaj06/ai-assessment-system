import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import toast from "react-hot-toast";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";

export default function Leaderboard() {
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    api
      .get(`/assessments/shared/${slug}/leaderboard`)
      .then((res) => setData(res.data))
      .catch((err) => {
        setHidden(err.response?.status === 403);
        if (err.response?.status !== 403) toast.error("Could not load leaderboard.");
      });
  }, [slug]);

  if (hidden) {
    return <p className="mx-auto max-w-md px-6 py-20 text-center text-slate-500">The leaderboard is not public for this assessment.</p>;
  }
  if (!data) return <Loader label="Loading leaderboard..." />;

  return (
    <div className="mx-auto max-w-2xl px-6 py-14">
      <h1 className="section-title mb-2">{data.topic}</h1>
      <p className="mb-8 text-sm text-slate-500">Top scorers on this assessment</p>

      <ThreeDCard flat className="overflow-hidden p-0">
        {data.leaderboard.length === 0 ? (
          <p className="p-8 text-center text-slate-400">No attempts yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-white/60 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-5 py-3">Rank</th>
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Score</th>
                <th className="px-5 py-3">Submitted</th>
              </tr>
            </thead>
            <tbody>
              {data.leaderboard.map((entry, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0">
                  <td className="px-5 py-3 font-bold text-brand-600">#{i + 1}</td>
                  <td className="px-5 py-3 text-slate-700">{entry.respondentName || "Anonymous"}</td>
                  <td className="px-5 py-3 font-semibold text-slate-800">{entry.score}
                    <span className="font-normal text-slate-400"> / {entry.totalMarks}</span>
                    <span className="ml-2 text-xs font-normal text-slate-400">{entry.percentage}%</span>
                    {entry.provisional && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">provisional</span>}
                  </td>
                  <td className="px-5 py-3 text-slate-400">{new Date(entry.submittedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ThreeDCard>
    </div>
  );
}
