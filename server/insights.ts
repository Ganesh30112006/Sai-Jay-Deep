// Business insights computed from the user's own stored feedback. With an LLM configured (Bedrock or
// Gemini), the real statistics (and a few example complaints, passed as data) are sent to it; otherwise,
// or on error, rule-based insights are produced from the same statistics.
import { config } from "./config";
import { log, errInfo } from "./logger";
import { llmAvailable, llmJSON } from "./nlp/llm";
import { INSIGHTS_SCHEMA, INSIGHTS_SYSTEM_PROMPT } from "./nlp/schema";
import { sentimentCounts, topicStats, keywordStats, periodChange, inWindow } from "../src/lib/stats";
import { GENERAL_TOPIC } from "../src/lib/taxonomy";
import type { FeedbackItem, InsightItem, InsightsResponse, SentimentType } from "../src/types";

export function summarise(items: FeedbackItem[], now = new Date()) {
  const s = sentimentCounts(items);
  const topics = topicStats(items).filter((t) => t.name !== GENERAL_TOPIC);
  const negKeywords = keywordStats(items.filter((f) => f.sentiment === "Negative"), 8);
  const posKeywords = keywordStats(items.filter((f) => f.sentiment === "Positive"), 8);
  const negShare = (xs: FeedbackItem[]) => (xs.length ? (xs.filter((f) => f.sentiment === "Negative").length / xs.length) * 100 : 0);
  const negChange = periodChange(items, 30, negShare, now);
  const volChange = periodChange(items, 30, (xs) => xs.length, now);
  return { s, topics, negKeywords, posKeywords, negChange, volChange, last30: inWindow(items, 30, now).length };
}

const round = (n: number) => Math.round(n * 10) / 10;

export function ruleBasedInsights(items: FeedbackItem[], lowConfidenceThreshold: number, now = new Date()): InsightItem[] {
  if (items.length === 0) return [];
  const { s, topics, negKeywords, negChange, volChange } = summarise(items, now);
  const out: InsightItem[] = [];
  const add = (i: Omit<InsightItem, "id">) => out.push({ id: `ins-${out.length + 1}`, ...i });

  const byComplaints = [...topics].filter((t) => t.negative > 0).sort((a, b) => b.negative - a.negative || b.negativePct - a.negativePct);
  if (byComplaints[0]) {
    const t = byComplaints[0];
    add({
      title: `${t.name} is the most common source of complaints (${t.negative} of ${s.negative} negative reviews).`,
      impact: t.negative / Math.max(1, s.negative) >= 0.3 ? "High" : "Medium",
      relatedSentiment: "Negative",
      trend: `${t.negativePct}% of ${t.name} mentions are negative`,
      metric: `${t.count} mentions in total`,
      recommendation: `Review the recent ${t.name} complaints with the responsible team and track whether the negative share falls next month.`,
      topic: t.name,
    });
  }
  const strengths = topics.filter((t) => t.count >= 3).sort((a, b) => b.positivePct - a.positivePct);
  if (strengths[0] && strengths[0].positive > 0) {
    const t = strengths[0];
    add({
      title: `${t.name} gets the most positive feedback (${t.positivePct}% of its mentions are positive).`,
      impact: "Medium",
      relatedSentiment: "Positive",
      trend: `${t.positive} positive of ${t.count} mentions`,
      metric: `${t.percentage}% of all reviews mention it`,
      recommendation: `Keep current ${t.name} standards and use these reviews in marketing or testimonials.`,
      topic: t.name,
    });
  }
  if (negChange.changePct !== null) {
    const up = negChange.current > negChange.previous;
    add({
      title: `The share of negative feedback ${up ? "rose" : "fell"} from ${round(negChange.previous)}% to ${round(negChange.current)}% in the last 30 days.`,
      impact: up && negChange.current - negChange.previous >= 5 ? "High" : "Low",
      relatedSentiment: up ? "Negative" : "Positive",
      trend: `${up ? "↑" : "↓"} ${Math.abs(round(negChange.current - negChange.previous))} percentage points vs the previous 30 days`,
      metric: `${volChange.current} reviews in the last 30 days (previous: ${volChange.previous})`,
      recommendation: up ? "Look at the newest negative reviews first to find what changed." : "Note which recent changes may have helped and keep them in place.",
      topic: "Overall",
    });
  }
  if (negKeywords.length) {
    add({
      title: `Words most often used in complaints: ${negKeywords.slice(0, 4).map((k) => `"${k.keyword}"`).join(", ")}.`,
      impact: "Medium",
      relatedSentiment: "Negative",
      trend: `"${negKeywords[0].keyword}" appears in ${negKeywords[0].count} negative reviews`,
      recommendation: "Search the feedback table for these words to read the underlying complaints.",
      topic: "Keywords",
    });
  }
  const lowConf = items.filter((f) => f.confidence < lowConfidenceThreshold).length;
  if (lowConf > 0) {
    add({
      title: `${lowConf} review${lowConf === 1 ? "" : "s"} have low analysis confidence and should be checked by a person.`,
      impact: lowConf / items.length > 0.2 ? "Medium" : "Low",
      relatedSentiment: "Neutral",
      trend: `Below the ${lowConfidenceThreshold}% confidence threshold set in Settings`,
      recommendation: "Open the Feedback table, filter by status \"Needs Review\", and confirm or correct these labels.",
      topic: "Data quality",
    });
  }
  return out;
}

export async function generateInsights(items: FeedbackItem[], lowConfidenceThreshold: number): Promise<InsightsResponse> {
  if (items.length === 0) return { insights: [], source: "rules", basedOn: 0 };
  if (llmAvailable()) {
    try {
      const sum = summarise(items);
      const examples = items
        .filter((f) => f.sentiment === "Negative")
        .slice(0, 8)
        .map((f) => f.feedbackText.slice(0, 300));
      const stats = {
        totalReviews: sum.s.total,
        sentimentPercent: { positive: sum.s.positivePct, neutral: sum.s.neutralPct, negative: sum.s.negativePct },
        reviewsLast30Days: sum.volChange.current,
        reviewsPrevious30Days: sum.volChange.previous,
        negativeSharePercentLast30Days: round(sum.negChange.current),
        negativeSharePercentPrevious30Days: round(sum.negChange.previous),
        topics: sum.topics.map((t) => ({ topic: t.name, mentions: t.count, sharePercent: t.percentage, positivePercent: t.positivePct, negativePercent: t.negativePct })),
        topComplaintKeywords: sum.negKeywords.map((k) => ({ keyword: k.keyword, count: k.count })),
        topPraiseKeywords: sum.posKeywords.map((k) => ({ keyword: k.keyword, count: k.count })),
      };
      const user = `<statistics>${JSON.stringify(stats)}</statistics>
<example_negative_reviews>${JSON.stringify(examples)}</example_negative_reviews>`;
      const out = await llmJSON({ system: INSIGHTS_SYSTEM_PROMPT, user, schema: INSIGHTS_SCHEMA as any, toolName: "record_insights", maxTokens: 2000, temperature: 0.2 });
      const raw = out?.insights;
      if (!Array.isArray(raw) || raw.length === 0) throw new Error("empty insights");
      const S: SentimentType[] = ["Positive", "Negative", "Neutral"];
      const insights: InsightItem[] = raw.slice(0, 5).map((r: any, i: number) => ({
        id: `ins-${i + 1}`,
        title: String(r.title || "").slice(0, 200),
        impact: ["High", "Medium", "Low"].includes(r.impact) ? r.impact : "Medium",
        relatedSentiment: S.includes(r.relatedSentiment) ? r.relatedSentiment : "Neutral",
        trend: String(r.trend || "").slice(0, 120),
        metric: r.metric ? String(r.metric).slice(0, 120) : undefined,
        recommendation: String(r.recommendation || "").slice(0, 300),
        topic: String(r.topic || "Overall").slice(0, 40),
      }));
      return { insights, source: config.llmProvider as "bedrock" | "gemini", basedOn: items.length };
    } catch (err: any) {
      log.warn("insights.llm_fallback", { provider: config.llmProvider, ...errInfo(err) });
    }
  }
  return { insights: ruleBasedInsights(items, lowConfidenceThreshold), source: "rules", basedOn: items.length };
}
