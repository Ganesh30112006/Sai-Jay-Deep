// Google Gemini (optional provider, LLM_PROVIDER=gemini). Uses the shared prompt and JSON schema.
import { GoogleGenAI } from "@google/genai";
import { config } from "../config";

let client: GoogleGenAI | null = null;
export function geminiClient(): GoogleGenAI | null {
  if (!config.geminiApiKey) return null;
  if (!client) client = new GoogleGenAI({ apiKey: config.geminiApiKey });
  return client;
}

/** Gemini's schema format is OpenAPI-style with upper-case type names. */
function toGeminiSchema(s: any): any {
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  if (!s || typeof s !== "object") return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "type" && typeof v === "string") out.type = v.toUpperCase();
    else if (k === "properties") out.properties = Object.fromEntries(Object.entries(v as any).map(([pk, pv]) => [pk, toGeminiSchema(pv)]));
    else if (k === "items") out.items = toGeminiSchema(v);
    else out[k] = v;
  }
  return out;
}

export async function geminiJSON(o: { system: string; user: string; schema: Record<string, unknown>; temperature?: number; maxTokens: number }): Promise<any> {
  const ai = geminiClient();
  if (!ai) throw new Error("Gemini is not configured (set GEMINI_API_KEY)");
  const response = await ai.models.generateContent({
    model: config.geminiModel,
    contents: o.user,
    config: {
      systemInstruction: o.system,
      responseMimeType: "application/json",
      responseSchema: toGeminiSchema(o.schema),
      temperature: o.temperature ?? 0,
      maxOutputTokens: o.maxTokens,
      abortSignal: AbortSignal.timeout(config.llmTimeoutMs),
    },
  });
  return JSON.parse((response.text || "").trim());
}
