import path from "path";
import dotenv from "dotenv";

dotenv.config({ quiet: true });

const env = process.env;
const geminiKey = env.GEMINI_API_KEY && env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY" ? env.GEMINI_API_KEY : null;
const awsRegion = env.BEDROCK_REGION || env.AWS_REGION || env.AWS_DEFAULT_REGION || null;

export type LLMProvider = "bedrock" | "gemini" | "none";

/**
 * LLM_PROVIDER=bedrock|gemini|none. Left unset ("auto"): Bedrock when an AWS region is set,
 * otherwise Gemini when GEMINI_API_KEY is set, otherwise none (local model only).
 */
function pickProvider(): LLMProvider {
  const p = (env.LLM_PROVIDER || "auto").toLowerCase();
  if (p === "bedrock" || p === "gemini" || p === "none") return p;
  if (awsRegion) return "bedrock";
  if (geminiKey) return "gemini";
  return "none";
}

const int = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== "" && v !== undefined ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

export const config = {
  port: int(env.PORT, 3000, 1, 65535),
  isProduction: env.NODE_ENV === "production",
  logLevel: (env.LOG_LEVEL || "info").toLowerCase(),

  llmProvider: pickProvider(),
  llmConcurrency: int(env.LLM_CONCURRENCY ?? env.GEMINI_CONCURRENCY, 4, 1, 32),
  llmTimeoutMs: int(env.LLM_TIMEOUT_MS, 30_000, 1_000, 120_000),

  // Amazon Bedrock (Converse API). Credentials come from the standard AWS chain:
  // env vars, ~/.aws (aws login / SSO / profile), or the IAM role of the ECS task / EC2 instance / App Runner service.
  awsRegion: awsRegion || "ap-south-1",
  bedrockModelId: env.BEDROCK_MODEL_ID || "global.amazon.nova-2-lite-v1:0",
  bedrockGuardrailId: env.BEDROCK_GUARDRAIL_ID || null,
  bedrockGuardrailVersion: env.BEDROCK_GUARDRAIL_VERSION || null,

  geminiApiKey: geminiKey,
  geminiModel: env.GEMINI_MODEL || "gemini-3.8-flash",

  localModelName: env.LOCAL_MODEL || "Xenova/twitter-roberta-base-sentiment-latest",
  modelCacheDir: path.resolve(env.MODEL_CACHE_DIR || ".cache/models"),
  dataDir: path.resolve(env.DATA_DIR || "data"),
  // Demo login for presentations. On by default in development, off in production unless enabled.
  // The demo account is an admin only outside production, so a public demo login can never manage users.
  demoAccount: env.DEMO_ACCOUNT ? env.DEMO_ACCOUNT === "true" : env.NODE_ENV !== "production",
  // First administrator. On start: creates this account if it does not exist (and asks for a new password
  // at first login), or promotes the existing account only if ADMIN_PASSWORD matches its password.
  adminEmail: (env.ADMIN_EMAIL || "").trim().toLowerCase() || null,
  adminPassword: env.ADMIN_PASSWORD || null,
  sessionDays: 7,
  maxTextLength: 5000,
  maxBatchItems: 500,
};

/** Model name shown in the UI and stored on each result for the active LLM provider. */
export function llmModelName(): string | null {
  if (config.llmProvider === "bedrock") return config.bedrockModelId;
  if (config.llmProvider === "gemini") return config.geminiApiKey ? config.geminiModel : null;
  return null;
}

export const DEMO_USER = {
  name: "Demo User",
  email: "demo@feedback-analyzer.local",
  password: "demo-account-2026",
  role: "Customer Experience Lead",
  company: "Demo Company",
};
