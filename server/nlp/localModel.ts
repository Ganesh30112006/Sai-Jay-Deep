// Local sentiment model: Twitter-RoBERTa (cardiffnlp, ONNX export by Xenova) run with transformers.js.
// Used whenever Gemini is not configured or fails. The model files (~125 MB, ~32 MB quantised) are
// downloaded on first use and cached in MODEL_CACHE_DIR.
import { config } from "../config";
import type { SentimentType } from "../../src/types";

type Classifier = (texts: string | string[], opts?: Record<string, unknown>) => Promise<any>;

let classifier: Classifier | null = null;
let loading: Promise<Classifier> | null = null;
export const localModelState: { state: "idle" | "loading" | "ready" | "error"; error?: string } = { state: "idle" };

const LABELS: Record<string, SentimentType> = { negative: "Negative", neutral: "Neutral", positive: "Positive", label_0: "Negative", label_1: "Neutral", label_2: "Positive" };

export function loadLocalModel(): Promise<Classifier> {
  if (classifier) return Promise.resolve(classifier);
  if (loading) return loading;
  localModelState.state = "loading";
  loading = (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    env.cacheDir = config.modelCacheDir;
    env.allowLocalModels = true;
    const pipe = (await pipeline("text-classification", config.localModelName, { dtype: "q8" })) as unknown as Classifier;
    classifier = pipe;
    localModelState.state = "ready";
    delete localModelState.error;
    return pipe;
  })().catch((err) => {
    localModelState.state = "error";
    localModelState.error = String(err?.message || err).slice(0, 300);
    loading = null;
    throw err;
  });
  return loading;
}

export interface LocalPrediction {
  sentiment: SentimentType;
  confidence: number; // 0-100, the model's softmax probability for the chosen label
}

/** Classifies texts in batches of 16. Texts are cut to ~256 tokens by the tokenizer. */
export async function classifyLocal(texts: string[]): Promise<LocalPrediction[]> {
  const pipe = await loadLocalModel();
  const out: LocalPrediction[] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const chunk = texts.slice(i, i + 16);
    const res = await pipe(chunk, { truncation: true, max_length: 256 } as any);
    const arr = Array.isArray(res) ? res : [res];
    for (const r of arr) {
      const top = Array.isArray(r) ? r[0] : r;
      out.push({
        sentiment: LABELS[String(top.label).toLowerCase()] || "Neutral",
        confidence: Math.round(Number(top.score) * 100),
      });
    }
  }
  return out;
}
