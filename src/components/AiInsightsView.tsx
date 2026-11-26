import React from "react";
import { FeedbackItem, InsightsResponse } from "../types";
import { sentimentCounts, topicStats, insightSourceLabel } from "../lib/stats";
import { GENERAL_TOPIC } from "../lib/taxonomy";
import {
  Sparkles,
  RefreshCw,
  TrendingUp,
  AlertTriangle,
  Lightbulb,
  CheckCircle2,
  ArrowRight,
  ShieldAlert,
  Compass,
} from "lucide-react";

interface Props {
  feedbacks: FeedbackItem[];
  insights: InsightsResponse | null;
  isLoading: boolean;
  onRefresh: () => void;
}

export const AiInsightsView: React.FC<Props> = ({ feedbacks, insights, isLoading, onRefresh }) => {
  const isGenerating = isLoading;
  const handleGenerate = onRefresh;
  const list = insights?.insights ?? [];
  const c = sentimentCounts(feedbacks);
  const topics = topicStats(feedbacks).filter((t) => t.name !== GENERAL_TOPIC);
  const best = [...topics].filter((t) => t.positive > 0).sort((a, b) => b.positive - a.positive)[0];
  const worst = [...topics].filter((t) => t.negative > 0).sort((a, b) => b.negative - a.negative)[0];

  const getImpactBadge = (impact: "High" | "Medium" | "Low") => {
    switch (impact) {
      case "High":
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" /> High Impact
          </span>
        );
      case "Medium":
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
            Medium Impact
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
            Low Impact
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            Executive Intelligence
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            AI-Generated Insights
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Insights calculated from your {feedbacks.length} stored reviews.
          </p>
        </div>

        <button
          id="generate-new-insights-btn"
          onClick={handleGenerate}
          disabled={isGenerating}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-200 transition-all flex items-center gap-2 disabled:opacity-70 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? "animate-spin" : ""}`} />
          {isGenerating ? "Generating..." : "Regenerate Insights"}
        </button>
      </div>

      {/* Summary box, calculated from the data */}
      <div className="p-5 sm:p-6 bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white rounded-2xl shadow-lg">
        <div className="space-y-3">
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/30 text-indigo-300 text-[10px] font-bold border border-indigo-400/30">
            {insightSourceLabel(insights?.source) ? `Written by ${insightSourceLabel(insights?.source)} from your statistics` : "Rule-based, from your statistics"}
          </span>
          {feedbacks.length === 0 ? (
            <h2 className="text-lg font-black">No feedback yet. Analyse some reviews to see insights here.</h2>
          ) : (
            <>
              <h2 className="text-lg sm:text-xl font-black">
                {c.positivePct}% of {c.total.toLocaleString()} reviews are positive and {c.negativePct}% are negative
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-3xl">
                {best ? `${best.name} receives the most praise (${best.positive} positive mentions). ` : ""}
                {worst ? `${worst.name} has the most complaints (${worst.negative} negative mentions).` : "There are no complaints in the stored feedback."}
              </p>
            </>
          )}
        </div>
      </div>

      {isGenerating && list.length === 0 && <p className="text-xs text-slate-500">Generating insights...</p>}
      {!isGenerating && feedbacks.length > 0 && list.length === 0 && (
        <p className="text-xs text-slate-500">Not enough data for insights yet. Add more reviews and regenerate.</p>
      )}

      {/* Insights Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {list.map((item) => (
          <div
            key={item.id}
            className="p-5 bg-white rounded-2xl border border-slate-200 hover:border-indigo-300 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                {getImpactBadge(item.impact)}
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                    (item.category || item.topic).includes("Product")
                      ? "bg-blue-50 text-blue-700 border border-blue-100"
                      : (item.category || item.topic).includes("Support")
                      ? "bg-rose-50 text-rose-700 border border-rose-100"
                      : (item.category || item.topic).includes("Pricing")
                      ? "bg-amber-50 text-amber-700 border border-amber-100"
                      : "bg-emerald-50 text-emerald-700 border border-emerald-100"
                  }`}
                >
                  {item.category || item.topic}
                </span>
              </div>

              <h3 className="text-sm font-bold text-slate-900 leading-snug">
                {item.title}
              </h3>

              <p className="text-xs text-slate-600 leading-relaxed">
                {item.description || item.trend}
              </p>

              {item.metric && (
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-600 bg-indigo-50/70 px-3 py-1.5 rounded-xl border border-indigo-100/80 w-fit">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>{item.metric}</span>
                </div>
              )}
            </div>

            <div className="mt-4 pt-3.5 border-t border-slate-100">
              <div className="flex items-start gap-2">
                <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Suggested action:</span>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    {item.recommendation}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
