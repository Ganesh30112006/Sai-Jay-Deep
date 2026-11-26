import React, { useState, useMemo } from "react";
import { FeedbackItem, InsightsResponse, UserPreferences } from "../types";
import { exportFeedbacksToCSV } from "../services/api";
import { sentimentCounts, topicStats, keywordStats, sourceCounts, toDay, todayISO, SOURCE_LABEL, periodChange, formatChange, insightSourceLabel } from "../lib/stats";
import { GENERAL_TOPIC, ruleBasedAction } from "../lib/taxonomy";
import { Printer, Download, Sparkles, CheckCircle2, AlertCircle, Lightbulb } from "lucide-react";

interface Props {
  feedbacks: FeedbackItem[];
  insights: InsightsResponse | null;
  preferences: UserPreferences;
}

type Period = "Last 30 Days" | "Last 90 Days" | "Year to Date" | "All Time";

function periodWindow(period: Period, now = new Date()): { from: number | null; days: number | null } {
  const today = toDay(now);
  if (period === "Last 30 Days") return { from: today - 29, days: 30 };
  if (period === "Last 90 Days") return { from: today - 89, days: 90 };
  if (period === "Year to Date") {
    const from = toDay(`${now.getFullYear()}-01-01`);
    return { from, days: today - from + 1 };
  }
  return { from: null, days: null };
}

const pick = (items: FeedbackItem[], topic: string, sentiment: string) =>
  items.find((f) => f.topics.includes(topic) && f.sentiment === sentiment);

export const ReportsView: React.FC<Props> = ({ feedbacks, insights, preferences }) => {
  const [period, setPeriod] = useState<Period>("All Time");

  const r = useMemo(() => {
    const { from, days } = periodWindow(period);
    const items = from === null ? feedbacks : feedbacks.filter((f) => toDay(f.createdAt) >= from);
    const c = sentimentCounts(items);
    const topics = topicStats(items).filter((t) => t.name !== GENERAL_TOPIC);
    const complaints = [...topics].filter((t) => t.negative > 0).sort((a, b) => b.negative - a.negative).slice(0, 3);
    const strengths = [...topics].filter((t) => t.positive > 0).sort((a, b) => b.positive - a.positive).slice(0, 3);
    return {
      items,
      c,
      topics: topics.slice(0, 6),
      keywords: keywordStats(items, 8),
      complaints,
      strengths,
      sources: sourceCounts(items),
      volume: periodChange(feedbacks, days, (xs) => xs.length),
    };
  }, [feedbacks, period]);

  const { items, c } = r;
  const recommendations =
    insights && insights.insights.length > 0 && period === "All Time"
      ? insights.insights.slice(0, 3).map((i) => ({ title: i.topic, text: i.recommendation }))
      : r.complaints.map((t) => ({ title: t.name, text: ruleBasedAction(t.name, "Negative") }));

  return (
    <div className="space-y-6">
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">Customer Feedback Analysis Report</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">A printable summary calculated from your stored feedback.</p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as Period)}
            className="px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-xl shadow-xs text-slate-700"
          >
            {(["Last 30 Days", "Last 90 Days", "Year to Date", "All Time"] as Period[]).map((p) => (
              <option key={p} value={p}>
                Period: {p}
              </option>
            ))}
          </select>
          <button
            id="print-report-btn"
            onClick={() => window.print()}
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-200 shadow-xs flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            Print / Save PDF
          </button>
          <button
            id="export-report-csv-btn"
            onClick={() => exportFeedbacksToCSV(items, preferences, `feedback_report_${period.toLowerCase().replace(/\s+/g, "_")}_${todayISO()}.csv`)}
            disabled={items.length === 0}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export Data ({items.length})
          </button>
        </div>
      </div>

      <div id="printable-report" className="p-6 sm:p-10 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-8 print:border-none print:shadow-none print:p-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-6 border-b border-slate-200 gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-600 uppercase tracking-wider">
              <Sparkles className="w-4 h-4" />
              AI Customer Feedback Analyzer
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900">Customer Feedback Report</h2>
            <div className="text-xs text-slate-500 font-semibold">{period}</div>
          </div>
          <div className="text-left sm:text-right text-xs text-slate-400 space-y-0.5">
            <div>Generated: {new Date().toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" })}</div>
            <div>
              Analysed by:{" "}
              {Object.entries(r.sources)
                .map(([k, n]) => `${SOURCE_LABEL[k] || k} (${n})`)
                .join(", ") || "none"}
            </div>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="text-sm text-slate-500">There is no feedback in this period. Choose a longer period or analyse some feedback first.</p>
        ) : (
          <>
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Summary</span>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                This report covers <strong>{c.total.toLocaleString()} customer reviews</strong>. <strong>{c.positivePct}%</strong> were positive,{" "}
                <strong>{c.neutralPct}%</strong> neutral and <strong>{c.negativePct}%</strong> negative.
                {r.strengths[0] && (
                  <>
                    {" "}The most praised topic was <em>{r.strengths[0].name}</em> ({r.strengths[0].positive} positive mentions).
                  </>
                )}
                {r.complaints[0] && (
                  <>
                    {" "}Most complaints were about <em>{r.complaints[0].name}</em> ({r.complaints[0].negative} negative mentions).
                  </>
                )}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 bg-white rounded-xl border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-400">Total Analysed</div>
                <div className="text-2xl font-black text-slate-900 mt-1">{c.total.toLocaleString()}</div>
                <div className="text-[10px] text-slate-500 font-bold mt-0.5">{formatChange(r.volume)}</div>
              </div>
              <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100">
                <div className="text-[11px] font-semibold text-emerald-700">Positive</div>
                <div className="text-2xl font-black text-emerald-900 mt-1">{c.positivePct}%</div>
                <div className="text-[10px] text-emerald-600 font-bold mt-0.5">{c.positive.toLocaleString()} reviews</div>
              </div>
              <div className="p-4 bg-amber-50/50 rounded-xl border border-amber-100">
                <div className="text-[11px] font-semibold text-amber-700">Neutral</div>
                <div className="text-2xl font-black text-amber-900 mt-1">{c.neutralPct}%</div>
                <div className="text-[10px] text-amber-600 font-bold mt-0.5">{c.neutral.toLocaleString()} reviews</div>
              </div>
              <div className="p-4 bg-rose-50/50 rounded-xl border border-rose-100">
                <div className="text-[11px] font-semibold text-rose-700">Negative</div>
                <div className="text-2xl font-black text-rose-900 mt-1">{c.negativePct}%</div>
                <div className="text-[10px] text-rose-600 font-bold mt-0.5">{c.negative.toLocaleString()} reviews</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Topic distribution</h3>
                <div className="space-y-2.5">
                  {r.topics.map((t) => (
                    <div key={t.name} className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">{t.name}</span>
                      <div className="flex items-center gap-3">
                        <div className="w-28 bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-indigo-600 h-full rounded-full" style={{ width: `${t.percentage}%` }} />
                        </div>
                        <span className="font-mono font-bold text-slate-900 w-12 text-right">{t.percentage}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Most frequent keywords</h3>
                <div className="grid grid-cols-2 gap-2">
                  {r.keywords.map((k) => (
                    <div key={k.keyword} className="p-2.5 rounded-lg border border-slate-100 bg-slate-50 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">#{k.keyword}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400 font-mono">{k.count}</span>
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                            k.sentiment === "Positive" ? "bg-emerald-100 text-emerald-800" : k.sentiment === "Negative" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {k.sentiment}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-5 rounded-2xl bg-rose-50/50 border border-rose-100 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-rose-800">
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                  Main complaint areas
                </div>
                {r.complaints.length === 0 ? (
                  <p className="text-xs text-rose-950">No negative reviews in this period.</p>
                ) : (
                  <ul className="space-y-2 text-xs text-rose-950">
                    {r.complaints.map((t) => {
                      const ex = pick(items, t.name, "Negative");
                      return (
                        <li key={t.name} className="flex items-start gap-2">
                          <span className="font-bold">•</span>
                          <span>
                            <strong>{t.name}:</strong> {t.negative} negative of {t.count} mentions ({t.negativePct}%).
                            {ex && <em className="block text-rose-800/80 mt-0.5">"{ex.feedbackText.slice(0, 140)}{ex.feedbackText.length > 140 ? "..." : ""}"</em>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="p-5 rounded-2xl bg-emerald-50/50 border border-emerald-100 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  What customers liked
                </div>
                {r.strengths.length === 0 ? (
                  <p className="text-xs text-emerald-950">No positive reviews in this period.</p>
                ) : (
                  <ul className="space-y-2 text-xs text-emerald-950">
                    {r.strengths.map((t) => {
                      const ex = pick(items, t.name, "Positive");
                      return (
                        <li key={t.name} className="flex items-start gap-2">
                          <span className="font-bold">•</span>
                          <span>
                            <strong>{t.name}:</strong> {t.positive} positive of {t.count} mentions ({t.positivePct}%).
                            {ex && <em className="block text-emerald-800/80 mt-0.5">"{ex.feedbackText.slice(0, 140)}{ex.feedbackText.length > 140 ? "..." : ""}"</em>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {recommendations.length > 0 && (
              <div className="p-5 rounded-2xl bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-100 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                  <Lightbulb className="w-4 h-4 text-indigo-600" />
                  Suggested actions{" "}
                  <span className="font-normal text-indigo-700">
                    ({insightSourceLabel(insights?.source) && period === "All Time" ? `from ${insightSourceLabel(insights?.source)} insights` : "rule-based, from the main complaint areas"})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  {recommendations.map((rec, i) => (
                    <div key={i} className="p-3 bg-white rounded-xl border border-indigo-100">
                      <span className="font-bold text-slate-900 block mb-1">
                        {i + 1}. {rec.title}
                      </span>
                      <p className="text-slate-600 text-[11px] leading-relaxed">{rec.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        <div className="pt-6 border-t border-slate-200 text-xs text-slate-400">
          Generated by AI Customer Feedback Analyzer from {items.length} stored review{items.length === 1 ? "" : "s"}.
        </div>
      </div>
    </div>
  );
};
