// Pure functions that turn the user's stored feedback into dashboard numbers.
// Every figure shown on the Overview, Analytics, Reports and Insights pages comes from here.
import { FeedbackItem, SentimentType, UserPreferences, FeedbackStatus } from "../types";

export type TimeRange = "7 Days" | "30 Days" | "3 Months" | "1 Year" | "All Time";
export const RANGE_DAYS: Record<TimeRange, number | null> = {
  "7 Days": 7,
  "30 Days": 30,
  "3 Months": 91,
  "1 Year": 365,
  "All Time": null,
};

const DAY = 86_400_000;

/** Calendar day number (days since 1970-01-01) of a YYYY-MM-DD string or a local Date. Timezone-safe. */
export function toDay(d: string | Date): number {
  if (typeof d === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
    if (m) return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
    d = new Date(d);
  }
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
}

const dayLabel = (d: number, opts: Intl.DateTimeFormatOptions) => new Date(d * DAY).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });

/** Today's date as YYYY-MM-DD in the local timezone. */
export function todayISO(now = new Date()): string {
  const y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, "0"), d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Items whose date falls inside the last `days` days (inclusive of today). `offsetDays` shifts the window back. */
export function inWindow(items: FeedbackItem[], days: number | null, now = new Date(), offsetDays = 0): FeedbackItem[] {
  if (days === null) return offsetDays === 0 ? items : [];
  const end = toDay(now) - offsetDays;
  const start = end - days + 1;
  return items.filter((f) => {
    const d = toDay(f.createdAt);
    return d >= start && d <= end;
  });
}

export interface SentimentCounts {
  total: number;
  positive: number;
  negative: number;
  neutral: number;
  positivePct: number;
  negativePct: number;
  neutralPct: number;
}

export function sentimentCounts(items: FeedbackItem[]): SentimentCounts {
  const c = { positive: 0, negative: 0, neutral: 0 };
  for (const f of items) {
    if (f.sentiment === "Positive") c.positive++;
    else if (f.sentiment === "Negative") c.negative++;
    else c.neutral++;
  }
  const total = items.length;
  const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  return { total, ...c, positivePct: pct(c.positive), negativePct: pct(c.negative), neutralPct: pct(c.neutral) };
}

/** Change between the current window and the window of the same length just before it. */
export interface PeriodChange {
  current: number;
  previous: number;
  /** Percentage change, or null when there is no earlier data to compare with. */
  changePct: number | null;
}

export function periodChange(items: FeedbackItem[], days: number | null, metric: (xs: FeedbackItem[]) => number, now = new Date()): PeriodChange {
  const current = metric(inWindow(items, days, now));
  if (days === null) return { current, previous: 0, changePct: null };
  const prevItems = inWindow(items, days, now, days);
  const previous = metric(prevItems);
  const changePct = prevItems.length === 0 || previous === 0 ? null : Math.round(((current - previous) / previous) * 1000) / 10;
  return { current, previous, changePct };
}

export interface TrendPoint {
  name: string;
  positive: number | null;
  neutral: number | null;
  negative: number | null;
  count: number;
}

/** Sentiment share (%) per time bucket: daily for 7/30 days, weekly for 3 months, monthly for 1 year / all time. */
export function sentimentTrend(items: FeedbackItem[], range: TimeRange, now = new Date()): TrendPoint[] {
  const scoped = inWindow(items, RANGE_DAYS[range], now);
  const end = toDay(now);
  // For "All Time", pick the bucket size from how far back the data actually goes.
  let days = RANGE_DAYS[range];
  if (days === null && scoped.length) {
    const span = end - scoped.reduce((m, f) => Math.min(m, toDay(f.createdAt)), end) + 1;
    if (span <= 31) days = Math.max(span, 7);
    else if (span <= 91) days = 91;
  }
  const fmtDay = (d: number) => dayLabel(d, { day: "numeric", month: "short" });

  let buckets: Array<{ name: string; from: number; to: number }> = [];
  if (days !== null && days <= 30) {
    for (let d = end - days + 1; d <= end; d++) buckets.push({ name: fmtDay(d), from: d, to: d });
  } else if (days !== null && days <= 91) {
    for (let w = 12; w >= 0; w--) {
      const to = end - w * 7, from = to - 6;
      buckets.push({ name: fmtDay(from), from, to });
    }
  } else {
    const startDay = days !== null ? end - days + 1 : scoped.reduce((m, f) => Math.min(m, toDay(f.createdAt)), end);
    const start = new Date(startDay * DAY);
    let y = start.getUTCFullYear(), mo = start.getUTCMonth();
    const lastY = now.getFullYear(), lastM = now.getMonth();
    while (y < lastY || (y === lastY && mo <= lastM)) {
      const from = Math.floor(Date.UTC(y, mo, 1) / DAY);
      const to = Math.floor(Date.UTC(y, mo + 1, 1) / DAY) - 1;
      buckets.push({ name: dayLabel(from, { month: "short", year: "2-digit" }), from, to });
      mo++;
      if (mo === 12) { mo = 0; y++; }
    }
  }

  return buckets.map((b) => {
    const inB = scoped.filter((f) => {
      const d = toDay(f.createdAt);
      return d >= b.from && d <= b.to;
    });
    if (inB.length === 0) return { name: b.name, positive: null, neutral: null, negative: null, count: 0 };
    const s = sentimentCounts(inB);
    return { name: b.name, positive: s.positivePct, neutral: s.neutralPct, negative: s.negativePct, count: s.total };
  });
}

export interface TopicStat {
  name: string;
  count: number;
  percentage: number; // share of feedback items mentioning this topic
  positive: number;
  negative: number;
  neutral: number;
  positivePct: number;
  negativePct: number;
  neutralPct: number;
}

export function topicStats(items: FeedbackItem[]): TopicStat[] {
  const map = new Map<string, { count: number; positive: number; negative: number; neutral: number }>();
  for (const f of items) {
    for (const t of new Set(f.topics)) {
      const s = map.get(t) || { count: 0, positive: 0, negative: 0, neutral: 0 };
      s.count++;
      if (f.sentiment === "Positive") s.positive++;
      else if (f.sentiment === "Negative") s.negative++;
      else s.neutral++;
      map.set(t, s);
    }
  }
  const total = items.length || 1;
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);
  return Array.from(map.entries())
    .map(([name, s]) => ({
      name,
      ...s,
      percentage: pct(s.count, total),
      positivePct: pct(s.positive, s.count),
      negativePct: pct(s.negative, s.count),
      neutralPct: pct(s.neutral, s.count),
    }))
    .sort((a, b) => b.count - a.count);
}

export interface KeywordStat {
  keyword: string;
  count: number;
  sentiment: SentimentType; // the sentiment this keyword appears with most often
}

export function keywordStats(items: FeedbackItem[], limit = 10): KeywordStat[] {
  const map = new Map<string, { count: number; Positive: number; Negative: number; Neutral: number }>();
  for (const f of items) {
    for (const k of new Set(f.keywords.map((x) => x.toLowerCase()))) {
      const s = map.get(k) || { count: 0, Positive: 0, Negative: 0, Neutral: 0 };
      s.count++;
      s[f.sentiment]++;
      map.set(k, s);
    }
  }
  return Array.from(map.entries())
    .map(([keyword, s]) => {
      const sentiment = (["Negative", "Positive", "Neutral"] as SentimentType[]).reduce((best, t) => (s[t] > s[best] ? t : best), "Neutral" as SentimentType);
      return { keyword, count: s.count, sentiment };
    })
    .sort((a, b) => b.count - a.count || a.keyword.localeCompare(b.keyword))
    .slice(0, limit);
}

export function sourceCounts(items: FeedbackItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of items) {
    const k = f.source || "unknown";
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

/** The status shown in the UI, derived from the user's current preferences. */
export function statusOf(item: FeedbackItem, prefs: UserPreferences): FeedbackStatus {
  if (item.confidence < prefs.confidenceThreshold) return "Needs Review";
  if (prefs.autoFlagComplaints && (item.complaintDetected || item.sentiment === "Negative")) return "Flagged";
  return "Analyzed";
}

export function formatChange(c: PeriodChange, unit = "%"): string {
  if (c.changePct === null) return "No earlier data to compare";
  const arrow = c.changePct > 0 ? "↑" : c.changePct < 0 ? "↓" : "→";
  return `${arrow} ${Math.abs(c.changePct)}${unit} vs previous period`;
}

/** Short display name of the cloud LLM, e.g. "AWS Bedrock (global.amazon.nova-2-lite-v1:0)". */
export function llmLabel(llm: { provider: string; model: string | null } | undefined, withModel = true): string | null {
  if (!llm || llm.provider === "none") return null;
  const name = llm.provider === "bedrock" ? "AWS Bedrock" : "Gemini";
  return withModel && llm.model ? `${name} (${llm.model})` : name;
}

/** Text for where insights came from. */
export function insightSourceLabel(source: string | undefined): string | null {
  return source === "bedrock" ? "AWS Bedrock" : source === "gemini" ? "Gemini" : null;
}

export const SOURCE_LABEL: Record<string, string> = {
  bedrock: "AWS Bedrock",
  gemini: "Gemini",
  "local-model": "Local AI model",
  "sample-data": "Sample data",
  unknown: "Unknown",
};
