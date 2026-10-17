import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import api from "../../api/axios";
import ThreeDCard from "../../components/ThreeDCard";
import Loader from "../../components/Loader";

export default function AdminModeration() {
  const [questions, setQuestions] = useState(null);

  function load() {
    api.get("/admin/questions?status=pending").then((res) => setQuestions(res.data.questions));
  }

  useEffect(load, []);

  async function act(id, action) {
    try {
      await api.patch(`/admin/questions/${id}/moderate`, { action });
      toast.success(`Question ${action}.`);
      load();
    } catch (err) {
      toast.error(err.friendlyMessage || "Action failed.");
    }
  }

  if (!questions) return <Loader label="Loading questions for review..." />;

  return questions.length === 0 ? (
    <ThreeDCard className="p-10 text-center text-slate-500">Nothing pending review right now.</ThreeDCard>
  ) : (
    <div className="space-y-4">
      {questions.map((q) => (
        <ThreeDCard key={q._id} className="p-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">
              {q.assessment?.topic} · {q.difficulty}
            </span>
            <div className="flex gap-3">
              <button onClick={() => act(q._id, "approved")} className="text-xs font-semibold text-emerald-600 hover:underline">Approve</button>
              <button onClick={() => act(q._id, "flagged")} className="text-xs font-semibold text-amber-600 hover:underline">Flag</button>
              <button onClick={() => act(q._id, "removed")} className="text-xs font-semibold text-rose-500 hover:underline">Remove</button>
            </div>
          </div>
          <p className="text-sm text-slate-700">{q.text}</p>
        </ThreeDCard>
      ))}
    </div>
  );
}
