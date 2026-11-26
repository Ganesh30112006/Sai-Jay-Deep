import { test } from "node:test";
import assert from "node:assert/strict";
import { sentimentCounts, inWindow, periodChange, topicStats, keywordStats, statusOf, sentimentTrend, toDay } from "../src/lib/stats.ts";
import type { FeedbackItem } from "../src/types.ts";

const NOW = new Date(2026, 10, 26); // 26 Nov 2026, local time
const item = (o: Partial<FeedbackItem>): FeedbackItem => ({
  id: Math.random().toString(36),
  customerName: "c",
  feedbackText: "t",
  sentiment: "Neutral",
  confidence: 90,
  topics: [],
  keywords: [],
  summary: "",
  createdAt: "2026-11-26",
  status: "Analyzed",
  ...o,
});

test("toDay is timezone-safe for date strings", () => {
  assert.equal(toDay("2026-11-26") - toDay("2026-11-25"), 1);
  assert.equal(toDay("2026-11-26"), toDay(NOW));
});

test("sentiment counts and percentages", () => {
  const c = sentimentCounts([item({ sentiment: "Positive" }), item({ sentiment: "Positive" }), item({ sentiment: "Negative" }), item({})]);
  assert.deepEqual([c.total, c.positive, c.negative, c.neutral], [4, 2, 1, 1]);
  assert.equal(c.positivePct, 50);
  assert.deepEqual(sentimentCounts([]).positivePct, 0);
});

test("time windows and period change", () => {
  const xs = [item({ createdAt: "2026-11-26" }), item({ createdAt: "2026-11-20" }), item({ createdAt: "2026-11-15" }), item({ createdAt: "2026-10-01" })];
  assert.equal(inWindow(xs, 7, NOW).length, 2);
  const ch = periodChange(xs, 7, (a) => a.length, NOW);
  assert.deepEqual([ch.current, ch.previous, ch.changePct], [2, 1, 100]);
  assert.equal(periodChange(xs, null, (a) => a.length, NOW).changePct, null);
  assert.equal(periodChange([item({})], 7, (a) => a.length, NOW).changePct, null); // nothing earlier
});

test("topic and keyword stats", () => {
  const xs = [
    item({ topics: ["Delivery"], sentiment: "Negative", keywords: ["late"] }),
    item({ topics: ["Delivery", "Pricing"], sentiment: "Positive", keywords: ["late", "cheap"] }),
  ];
  const t = topicStats(xs);
  assert.equal(t[0].name, "Delivery");
  assert.equal(t[0].count, 2);
  assert.equal(t[0].negativePct, 50);
  assert.equal(keywordStats(xs)[0].keyword, "late");
});

test("status follows the user's preferences", () => {
  const neg = item({ sentiment: "Negative", complaintDetected: true, confidence: 80 });
  assert.equal(statusOf(neg, { confidenceThreshold: 60, autoFlagComplaints: true }), "Flagged");
  assert.equal(statusOf(neg, { confidenceThreshold: 60, autoFlagComplaints: false }), "Analyzed");
  assert.equal(statusOf(neg, { confidenceThreshold: 90, autoFlagComplaints: true }), "Needs Review");
});

test("trend buckets cover the range and leave empty days as gaps", () => {
  const pts = sentimentTrend([item({ sentiment: "Positive", createdAt: "2026-11-26" })], "7 Days", NOW);
  assert.equal(pts.length, 7);
  assert.equal(pts[6].positive, 100);
  assert.equal(pts[0].positive, null);
});
