import React, { useState } from "react";
import { FeedbackItem } from "../types";
import { TimeRange, RANGE_DAYS, inWindow, sentimentCounts, sentimentTrend, topicStats, keywordStats } from "../lib/stats";
import {
  BarChart2,
  PieChart as PieChartIcon,
  Tag,
  TrendingUp,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Layers,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  Legend,
} from "recharts";

interface Props {
  feedbacks: FeedbackItem[];
  onFilterByKeyword: (keyword: string) => void;
  onFilterByTopic: (topic: string) => void;
}

export const AnalyticsView: React.FC<Props> = ({
  feedbacks,
  onFilterByKeyword,
  onFilterByTopic,
}) => {
  const [timeRange, setTimeRange] = useState<TimeRange>("All Time");
  const [activeSubTab, setActiveSubTab] = useState<"sentiment" | "topics" | "keywords">("sentiment");

  // All charts are calculated from the user's feedback in the selected time range.
  const scoped = inWindow(feedbacks, RANGE_DAYS[timeRange]);
  const c = sentimentCounts(scoped);
  const trends = sentimentTrend(feedbacks, timeRange);
  const donutData = [
    { name: "Positive", value: c.positive, color: "#10b981" },
    { name: "Neutral", value: c.neutral, color: "#fbbf24" },
    { name: "Negative", value: c.negative, color: "#f43f5e" },
  ].filter((d) => d.value > 0);
  const topics = topicStats(scoped);
  const topicSentimentData = topics.slice(0, 6).map((t) => ({
    name: t.name.length > 14 ? t.name.slice(0, 13) + "." : t.name,
    positive: t.positivePct,
    neutral: t.neutralPct,
    negative: t.negativePct,
  }));
  const keywords = keywordStats(scoped, 10);
  const empty = scoped.length === 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Customer Analytics & NLP Insights
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Sentiment, topics and keywords calculated from {scoped.length} review{scoped.length === 1 ? "" : "s"} in this period.
          </p>
        </div>

        {/* Time horizon pill */}
        <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-xs self-start sm:self-auto">
          {(["7 Days", "30 Days", "3 Months", "1 Year", "All Time"] as const).map((range) => (
            <button
              key={range}
              onClick={() => setTimeRange(range)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                timeRange === range
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              {range}
            </button>
          ))}
        </div>
      </div>

      {empty && (
        <div className="p-6 bg-white rounded-2xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
          No reviews in this time range. Choose a longer range or analyse some feedback first.
        </div>
      )}

      {/* Sub tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          onClick={() => setActiveSubTab("sentiment")}
          className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-2 ${
            activeSubTab === "sentiment"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <PieChartIcon className="w-4 h-4" />
          Sentiment Analytics
        </button>
        <button
          onClick={() => setActiveSubTab("topics")}
          className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-2 ${
            activeSubTab === "topics"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <Layers className="w-4 h-4" />
          Topic Breakdown
        </button>
        <button
          onClick={() => setActiveSubTab("keywords")}
          className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-2 ${
            activeSubTab === "keywords"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <Tag className="w-4 h-4" />
          Keyword Frequency
        </button>
      </div>

      {/* TAB 1: SENTIMENT ANALYTICS */}
      {activeSubTab === "sentiment" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Donut Chart */}
            <div className="lg:col-span-4 p-5 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Sentiment Donut Distribution</h3>
                <p className="text-xs text-slate-500">Overall ratio for {timeRange.toLowerCase()}</p>

                <div className="h-56 w-full mt-3 relative flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={85}
                        paddingAngle={4}
                        dataKey="value"
                      >
                        {donutData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val) => [`${val} reviews`, "Count"]}
                        contentStyle={{
                          backgroundColor: "#ffffff",
                          borderRadius: "12px",
                          border: "1px solid #e2e8f0",
                          fontSize: "12px",
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-black text-slate-900">{Math.round((c.positivePct + c.neutralPct) * 10) / 10}%</span>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Pos+Neu</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
                <div className="p-2 bg-emerald-50 rounded-xl">
                  <div className="text-[10px] font-bold text-emerald-700">Positive</div>
                  <div className="text-base font-extrabold text-emerald-900">{c.positivePct}%</div>
                </div>
                <div className="p-2 bg-amber-50 rounded-xl">
                  <div className="text-[10px] font-bold text-amber-700">Neutral</div>
                  <div className="text-base font-extrabold text-amber-900">{c.neutralPct}%</div>
                </div>
                <div className="p-2 bg-rose-50 rounded-xl">
                  <div className="text-[10px] font-bold text-rose-700">Negative</div>
                  <div className="text-base font-extrabold text-rose-900">{c.negativePct}%</div>
                </div>
              </div>
            </div>

            {/* Line Chart */}
            <div className="lg:col-span-8 p-5 bg-white rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Sentiment Trajectory ({timeRange})</h3>
                  <p className="text-xs text-slate-500">Share of each sentiment per period; gaps mean no reviews</p>
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold">
                  <span className="text-emerald-600 flex items-center gap-1">● Positive</span>
                  <span className="text-amber-500 flex items-center gap-1">● Neutral</span>
                  <span className="text-rose-500 flex items-center gap-1">● Negative</span>
                </div>
              </div>

              <div className="h-64 sm:h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trends} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} tickLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderRadius: "12px",
                        border: "1px solid #e2e8f0",
                        fontSize: "12px",
                      }}
                    />
                    <Line connectNulls type="monotone" dataKey="positive" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} name="Positive %" />
                    <Line connectNulls type="monotone" dataKey="neutral" stroke="#fbbf24" strokeWidth={2.5} dot={{ r: 3 }} name="Neutral %" />
                    <Line connectNulls type="monotone" dataKey="negative" stroke="#f43f5e" strokeWidth={3} dot={{ r: 4 }} name="Negative %" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TOPIC BREAKDOWN */}
      {activeSubTab === "topics" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Topic Share Bar Chart */}
            <div className="lg:col-span-6 p-5 bg-white rounded-2xl border border-slate-200 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 mb-1">Topic Distribution Volume</h3>
              <p className="text-xs text-slate-500 mb-4">Share of reviews that mention each topic (click to filter)</p>

              <div className="space-y-3.5">
                {topics.map((t, idx) => (
                  <div
                    key={idx}
                    onClick={() => onFilterByTopic(t.name)}
                    className="p-2.5 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer border border-transparent hover:border-slate-200 group"
                  >
                    <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                      <span className="text-slate-800 group-hover:text-indigo-600 transition-colors">
                        {t.name}
                      </span>
                      <span className="text-indigo-600 font-extrabold">{t.percentage}% ({t.count.toLocaleString()})</span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-indigo-600 h-full rounded-full transition-all duration-500"
                        style={{ width: `${t.percentage}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Topic Sentiment Matrix */}
            <div className="lg:col-span-6 p-5 bg-white rounded-2xl border border-slate-200 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 mb-1">Sentiment By Vertical (%)</h3>
              <p className="text-xs text-slate-500 mb-4">Positive, neutral and negative share within each topic</p>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topicSentimentData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} tickLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderRadius: "12px",
                        border: "1px solid #e2e8f0",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }} />
                    <Bar dataKey="positive" fill="#10b981" name="Positive %" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="neutral" fill="#fbbf24" name="Neutral %" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="negative" fill="#f43f5e" name="Negative %" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: KEYWORD FREQUENCY */}
      {activeSubTab === "keywords" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Top Keywords Ranking */}
            <div className="lg:col-span-7 p-5 bg-white rounded-2xl border border-slate-200 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 mb-1">High-Frequency Keywords</h3>
              <p className="text-xs text-slate-500 mb-4">Click any keyword to filter related customer reviews</p>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={keywords}
                    layout="vertical"
                    margin={{ top: 0, right: 20, left: 20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" stroke="#94a3b8" fontSize={11} tickLine={false} />
                    <YAxis type="category" dataKey="keyword" stroke="#94a3b8" fontSize={11} tickLine={false} width={80} />
                    <Tooltip
                      formatter={(val) => [`${val} mentions`, "Frequency"]}
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderRadius: "12px",
                        border: "1px solid #e2e8f0",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="count" fill="#6366f1" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Keyword Interactive Cloud Cards */}
            <div className="lg:col-span-5 p-5 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">Keyword Sentiment Valence</h3>
                <p className="text-xs text-slate-500 mb-4">The sentiment each keyword appears with most often</p>

                <div className="grid grid-cols-2 gap-2.5">
                  {keywords.map((kw, i) => (
                    <button
                      key={i}
                      onClick={() => onFilterByKeyword(kw.keyword)}
                      className="p-3 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/20 text-left transition-all group"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800 group-hover:text-indigo-600">
                          #{kw.keyword}
                        </span>
                        <span
                          className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                            kw.sentiment === "Positive"
                              ? "bg-emerald-50 text-emerald-700"
                              : kw.sentiment === "Negative"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {kw.sentiment}
                        </span>
                      </div>
                      <div className="mt-2 flex items-baseline justify-between text-[11px] text-slate-500">
                        <span>{kw.count} mentions</span>
                        <span className="text-indigo-600 font-bold group-hover:underline">Filter →</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 mt-2 border-t border-slate-100 text-xs text-slate-400 italic">
                Counts are the number of reviews that contain each keyword.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
