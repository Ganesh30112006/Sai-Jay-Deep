// Chooses the engine for each text: the cloud LLM (Bedrock or Gemini) when configured and available,
// otherwise (or on any LLM error) the local RoBERTa model. Every result records which engine produced it.
import { config, llmModelName } from "../config";
import { log } from "../logger";
import { detectTopics, ruleBasedAction, GENERAL_TOPIC } from "../../src/lib/taxonomy";
import type { AnalysisResponse, AnalysisSource } from "../../src/types";
import { llmAvailable, llmJSON, llmState } from "./llm";
import { ANALYSIS_SCHEMA, ANALYSIS_SYSTEM_PROMPT, feedbackMessage, validateAnalysisOutput } from "./schema";
import { classifyLocal } from "./localModel";
import { extractKeywords, extractiveSummary } from "./text";

export const engineStats = { llm: 0, local: 0 };

/** Local path: model for sentiment, whole-word rules for topics, frequency keywords, extractive summary. */
export async function analyzeLocalBatch(texts: string[]): Promise<AnalysisResponse[]> {
  const preds = await classifyLocal(texts);
  engineStats.local += texts.length;
  return texts.map((text, i) => {
    const { sentiment, confidence } = preds[i];
    const topics = detectTopics(text);
    const keywords = extractKeywords(text, 5);
    const complaint = sentiment === "Negative";
    const main = topics[0];
    return {
      sentiment,
      confidence,
      topics,
      keywords,
      summary: extractiveSummary(text, keywords),
      complaintDetected: complaint,
      complaintCategory: complaint ? main : null,
      actionRecommendation: ruleBasedAction(main === GENERAL_TOPIC ? GENERAL_TOPIC : main, sentiment),
      source: "local-model",
      modelName: config.localModelName,
    };
  });
}

export async function analyzeWithLLM(text: string): Promise<AnalysisResponse> {
  const raw = await llmJSON({
    system: ANALYSIS_SYSTEM_PROMPT,
    user: feedbackMessage(text),
    schema: ANALYSIS_SCHEMA as any,
    toolName: "record_feedback_analysis",
    maxTokens: 800,
  });
  return { ...validateAnalysisOutput(raw), source: config.llmProvider as AnalysisSource, modelName: llmModelName() || "" };
}

/** Runs `fn` over items with at most `limit` in flight. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

export async function analyzeTexts(texts: string[]): Promise<AnalysisResponse[]> {
  const results = new Array<AnalysisResponse | null>(texts.length).fill(null);
  if (llmAvailable()) {
    let failed = 0;
    await mapLimit(texts, config.llmConcurrency, async (t, i) => {
      if (!llmAvailable()) return; // breaker opened during this batch
      try {
        results[i] = await analyzeWithLLM(t);
        engineStats.llm++;
      } catch {
        failed++;
      }
    });
    if (failed) log.warn("analyze.llm_fallback", { provider: config.llmProvider, failed, total: texts.length, lastError: llmState.lastError });
  }
  const pending = results.map((r, i) => (r ? -1 : i)).filter((i) => i >= 0);
  if (pending.length) {
    const local = await analyzeLocalBatch(pending.map((i) => texts[i]));
    pending.forEach((idx, k) => (results[idx] = local[k]));
  }
  return results as AnalysisResponse[];
}
