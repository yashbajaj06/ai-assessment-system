import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, CartesianGrid } from "recharts";
import api from "../../api/axios";
import ThreeDCard from "../../components/ThreeDCard";
import Loader from "../../components/Loader";
import AnalyticsSection from "../../components/AnalyticsSection";

const COLORS = ["#5b6cf9", "#8093ff", "#aebcff", "#d3ddff"];

export default function AdminStats() {
  const [stats, setStats] = useState(null);

  useEffect(() => {
    api.get("/admin/stats").then((res) => setStats(res.data)).catch((err) => toast.error(err.friendlyMessage || "Could not load stats."));
  }, []);

  if (!stats) return <Loader label="Crunching usage numbers..." />;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Total Users", value: stats.totalUsers },
          { label: "Assessments Generated", value: stats.totalAssessments },
          { label: "Questions in Bank", value: stats.totalQuestions },
          { label: "Estimated AI Spend", value: `$${(stats.totalEstimatedAiCostUSD || 0).toFixed(2)}` },
          { label: "Student Attempts", value: stats.totalAttempts ?? 0 },
          { label: "Average Score", value: `${stats.averageScorePercentage ?? 0}%` },
          { label: "Waiting for Grading", value: stats.attemptsAwaitingReview ?? 0 },
        ].map((s) => (
          <ThreeDCard key={s.label} className="p-6 text-center">
            <p className="text-3xl font-extrabold text-brand-700">{s.value}</p>
            <p className="mt-1 text-sm text-slate-500">{s.label}</p>
          </ThreeDCard>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ThreeDCard className="p-6">
          <h3 className="mb-4 font-bold text-slate-800">Most requested topics</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={stats.topicBreakdown}>
              <XAxis dataKey="_id" tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={60} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="count" fill="#5b6cf9" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ThreeDCard>

        <ThreeDCard className="p-6">
          <h3 className="mb-4 font-bold text-slate-800">Category split</h3>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={stats.categoryBreakdown} dataKey="count" nameKey="_id" outerRadius={90} label>
                {stats.categoryBreakdown.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </ThreeDCard>

        <ThreeDCard className="p-6 lg:col-span-2">
          <h3 className="mb-4 font-bold text-slate-800">Assessments generated over time</h3>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={stats.dailyVolume}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef0fb" />
              <XAxis dataKey="_id" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Line type="monotone" dataKey="count" stroke="#5b6cf9" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </ThreeDCard>
      </div>

      <AnalyticsSection />
    </div>
  );
}
