// One entry point for the cloud LLM, whichever provider is configured (Bedrock or Gemini).
// A circuit breaker stops calling the provider for a while after a configuration error
// (expired credentials, no model access, wrong model id), so a 500-row upload does not make
// 500 failing calls before falling back to the local model.
import { config, llmModelName } from "../config";
import { log } from "../logger";
import { bedrockJSON, isConfigError } from "./bedrock";
import { geminiJSON } from "./gemini";

const BREAKER_MS = 5 * 60_000;

export const llmState = {
  calls: 0,
  errors: 0,
  lastError: "" as string,
  disabledUntil: 0,
};

export function llmConfigured(): boolean {
  if (config.llmProvider === "bedrock") return true;
  if (config.llmProvider === "gemini") return !!config.geminiApiKey;
  return false;
}

/** True when the LLM should be tried now (configured and the breaker is closed). */
export function llmAvailable(now = Date.now()): boolean {
  return llmConfigured() && now >= llmState.disabledUntil;
}

export interface LLMRequest {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  toolName: string;
  maxTokens: number;
  temperature?: number;
}

export async function llmJSON(req: LLMRequest): Promise<any> {
  if (!llmAvailable()) throw new Error("LLM is not available");
  llmState.calls++;
  try {
    return config.llmProvider === "bedrock" ? await bedrockJSON(req) : await geminiJSON(req);
  } catch (err: any) {
    llmState.errors++;
    llmState.lastError = `${err?.name || "Error"}: ${String(err?.message || err)}`.slice(0, 300);
    if (config.llmProvider === "bedrock" && isConfigError(err)) {
      llmState.disabledUntil = Date.now() + BREAKER_MS;
      log.error("llm.disabled", { provider: config.llmProvider, model: llmModelName(), minutes: BREAKER_MS / 60_000, error: llmState.lastError });
    }
    throw err;
  }
}

/** For tests. */
export function resetLLMState() {
  Object.assign(llmState, { calls: 0, errors: 0, lastError: "", disabledUntil: 0 });
}
