import { test } from "node:test";
import assert from "node:assert/strict";
import { detectTopics, sanitizeTopics, ruleBasedAction, GENERAL_TOPIC } from "../src/lib/taxonomy.ts";
import { extractKeywords, extractiveSummary } from "../server/nlp/text.ts";
import { validateAnalysisOutput } from "../server/nlp/schema.ts";

test("topic rules match whole words only", () => {
  assert.deepEqual(detectTopics("I am happy with the purchase."), [GENERAL_TOPIC]); // "happy" is not "app"
  assert.ok(!detectTopics("Quick reply, thanks").includes("User Experience")); // "quick" is not "ui"
  assert.ok(!detectTopics("The charger stopped working").includes("Pricing")); // "charger" is not "charge"
  assert.ok(!detectTopics("I want to report a problem").includes("Customer Support")); // "report" is not "rep"
});

test("topic rules find the expected topics", () => {
  assert.deepEqual(detectTopics("Delivery was late and the box was crushed"), ["Delivery", "Packaging"]);
  assert.ok(detectTopics("My subscription renewal charged me twice").includes("Account & Billing"));
  assert.ok(detectTopics("The app is slow and keeps crashing").includes("Performance"));
});

test("sanitizeTopics drops anything outside the allowed list", () => {
  assert.deepEqual(sanitizeTopics(["Delivery", "Hacked", 5, "Delivery"]), ["Delivery"]);
  assert.deepEqual(sanitizeTopics("nope"), [GENERAL_TOPIC]);
});

test("rule-based action exists for every topic and tone", () => {
  assert.match(ruleBasedAction("Delivery", "Negative"), /courier/);
  assert.ok(ruleBasedAction("Unknown topic", "Positive").length > 0);
});

test("keywords skip stopwords, handles and urls", () => {
  const kw = extractKeywords("@airline my flight flight was delayed https://t.co/x and the staff were rude", 3);
  assert.deepEqual(kw, ["flight", "delayed", "staff"]);
});

test("extractive summary returns a sentence from the text", () => {
  const text = "Ordered on Monday. The delivery was late by three days, and the courier never called. Otherwise fine.";
  const s = extractiveSummary(text, ["delivery", "late", "courier"]);
  assert.ok(text.includes(s));
  assert.match(s, /courier/);
});

test("LLM output is validated", () => {
  const ok = validateAnalysisOutput({ sentiment: "Negative", confidence: 140, topics: ["Delivery", "Made up"], keywords: ["Late"], summary: "s", complaintDetected: true, complaintCategory: "Delivery", actionRecommendation: "a" });
  assert.equal(ok.confidence, 100);
  assert.deepEqual(ok.topics, ["Delivery"]);
  assert.deepEqual(ok.keywords, ["late"]);
  assert.equal(ok.complaintCategory, "Delivery");
  assert.throws(() => validateAnalysisOutput({ sentiment: "Very positive" }), /invalid sentiment/);
  assert.throws(() => validateAnalysisOutput(null), /no JSON/);
});
