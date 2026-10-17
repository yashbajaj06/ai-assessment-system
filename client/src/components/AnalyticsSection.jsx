import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import api from "../api/axios";
import ThreeDCard from "./ThreeDCard";
import Loader from "./Loader";
import { heatColor, formatChange, shortDate } from "../utils/analytics";

const RANGES = [7, 30, 90, 180];

function Delta({ change, days }) {
  const { label, arrow } = formatChange(change);
  return (
    <p className="mt-1 text-xs text-slate-500">
      <span aria-hidden="true">{arrow} </span>
      {label} vs previous {days} days
    </p>
  );
}

// One measure per chart - never two scales on one axis.
function TrendChart({ title, data, dataKey, color = "#5b6cf9", format }) {
  return (
    <ThreeDCard className="p-6">
      <h3 className="mb-4 font-bold text-slate-800">{title}</h3>
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={data} margin={{ left: -10, right: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eef0fb" />
          <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} minTickGap={24} />
          <YAxis allowDecimals={dataKey === "aiCostUSD"} tick={{ fontSize: 11 }} tickFormatter={format} />
          <Tooltip labelFormatter={shortDate} formatter={(v) => [format ? format(v) : v, title]} />
          <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
        </LineChart>
      </ResponsiveContainer>
    </ThreeDCard>
  );
}

function Heatmap({ heatmap }) {
  if (!heatmap.topics.length) {
    return <p className="text-sm text-slate-500">No assessments in this period yet.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-sm">
        <caption className="sr-only">Assessments per topic per week; darker means more</caption>
        <thead>
          <tr>
            <th scope="col" className="min-w-[8rem] text-left text-xs font-semibold text-slate-500">
              Topic
            </th>
            {heatmap.weeks.map((w) => (
              <th key={w} scope="col" className="px-1 text-center text-[11px] font-medium text-slate-500">
                {shortDate(w)}
              </th>
            ))}
            <th scope="col" className="px-2 text-right text-xs font-semibold text-slate-500">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {heatmap.topics.map((t) => (
            <tr key={t.topic}>
              <th scope="row" className="max-w-[12rem] truncate pr-2 text-left font-medium text-slate-700" title={t.topic}>
                {t.topic}
              </th>
              {t.counts.map((count, i) => {
                const { background, color } = heatColor(count, heatmap.max);
                return (
                  <td
                    key={i}
                    tabIndex={0}
                    title={`${t.topic} — week of ${shortDate(heatmap.weeks[i])}: ${count} assessment${count === 1 ? "" : "s"}`}
                    aria-label={`${t.topic}, week of ${shortDate(heatmap.weeks[i])}: ${count}`}
                    style={{ background, color }}
                    className="h-9 min-w-[2.5rem] rounded-md text-center text-xs font-semibold outline-none focus:ring-2 focus:ring-brand-500"
                  >
                    {count || ""}
                  </td>
                );
              })}
              <td className="px-2 text-right font-semibold text-slate-700">{t.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-slate-400">
        Each column is a full 7-day window starting on the date shown; the right-most is the most recent. Topics that differ only by capitalisation count as one.
      </p>
    </div>
  );
}

export default function AnalyticsSection() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get("/admin/analytics", { params: { days } })
      .then((res) => !cancelled && setData(res.data))
      .catch((err) => !cancelled && toast.error(err.friendlyMessage || "Could not load analytics."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [days]);

  const kpis = data
    ? [
        { label: "Assessments", value: data.totals.assessments, change: data.change.assessments },
        { label: "Questions", value: data.totals.questions, change: data.change.questions },
        { label: "New users", value: data.totals.newUsers, change: data.change.newUsers },
        { label: "AI spend", value: `$${data.totals.aiCostUSD.toFixed(2)}`, change: data.change.aiCostUSD },
      ]
    : [];

  return (
    <section className="space-y-6" aria-labelledby="analytics-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="analytics-title" className="text-xl font-extrabold text-slate-800">
          Trends &amp; topics
        </h2>
        <div role="group" aria-label="Time range" className="flex gap-2">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              aria-pressed={days === r}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                days === r ? "bg-brand-600 text-white" : "bg-white text-slate-500 hover:bg-brand-50"
              }`}
            >
              {r}d
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <Loader label="Loading trends..." />
      ) : data ? (
        <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <div className="mb-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {kpis.map((k) => (
              <ThreeDCard key={k.label} className="p-5 text-center">
                <p className="text-3xl font-extrabold text-brand-700">{k.value}</p>
                <p className="mt-1 text-sm text-slate-500">
                  {k.label} · last {data.range.days} days
                </p>
                <Delta change={k.change} days={data.range.days} />
              </ThreeDCard>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <TrendChart title="Assessments per day" data={data.daily} dataKey="assessments" />
            <TrendChart title="Questions generated per day" data={data.daily} dataKey="questions" />
            <TrendChart title="New users per day" data={data.daily} dataKey="newUsers" />
            <TrendChart title="Estimated AI spend per day" data={data.daily} dataKey="aiCostUSD" format={(v) => `$${Number(v).toFixed(2)}`} />
          </div>

          <ThreeDCard className="mt-6 p-6">
            <h3 className="mb-4 font-bold text-slate-800">Topic heatmap</h3>
            <Heatmap heatmap={data.heatmap} />
          </ThreeDCard>

          <details className="mt-4 rounded-xl border border-slate-200 bg-white/50 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">View daily numbers as a table</summary>
            <div className="mt-3 max-h-72 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white text-left text-xs text-slate-500">
                  <tr>
                    <th className="py-1 pr-3">Date</th>
                    <th className="py-1 pr-3">Assessments</th>
                    <th className="py-1 pr-3">Questions</th>
                    <th className="py-1 pr-3">New users</th>
                    <th className="py-1">AI spend</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.daily].reverse().map((d) => (
                    <tr key={d.date} className="border-t border-slate-100">
                      <td className="py-1 pr-3">{d.date}</td>
                      <td className="py-1 pr-3">{d.assessments}</td>
                      <td className="py-1 pr-3">{d.questions}</td>
                      <td className="py-1 pr-3">{d.newUsers}</td>
                      <td className="py-1">${d.aiCostUSD.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      ) : null}
    </section>
  );
}
