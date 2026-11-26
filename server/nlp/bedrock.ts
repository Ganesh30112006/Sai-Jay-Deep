// Amazon Bedrock via the Converse API. Structured output is obtained by forcing a single tool call whose
// input schema is the JSON schema we want, so the model's answer arrives as a parsed object.
import { BedrockRuntimeClient, ConverseCommand, type ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import { config } from "../config";

let client: BedrockRuntimeClient | null = null;

/** Lazily created client. Credentials come from the default AWS provider chain. */
export function bedrockClient(): BedrockRuntimeClient {
  if (!client) {
    client = new BedrockRuntimeClient({
      region: config.awsRegion,
      maxAttempts: 4, // ThrottlingException, ModelTimeout, 5xx are retried by the SDK
      retryMode: "adaptive",
    });
  }
  return client;
}

/** For tests: swap the client for a fake one. */
export function setBedrockClient(c: { send: (cmd: any, opts?: any) => Promise<any> } | null) {
  client = c as BedrockRuntimeClient | null;
}

export interface BedrockJSONOptions {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  toolName: string;
  maxTokens: number;
  temperature?: number;
}

export async function bedrockJSON(o: BedrockJSONOptions): Promise<any> {
  const input: ConverseCommandInput = {
    modelId: config.bedrockModelId,
    system: [{ text: o.system }],
    messages: [{ role: "user", content: [{ text: o.user }] }],
    // Always set maxTokens: leaving it unset reserves the model maximum against the account quota.
    inferenceConfig: { maxTokens: o.maxTokens, temperature: o.temperature ?? 0 },
    toolConfig: {
      tools: [{ toolSpec: { name: o.toolName, description: "Return the result in this exact structure.", inputSchema: { json: o.schema as any } } }],
      toolChoice: { tool: { name: o.toolName } },
    },
  };
  if (config.bedrockGuardrailId && config.bedrockGuardrailVersion) {
    input.guardrailConfig = { guardrailIdentifier: config.bedrockGuardrailId, guardrailVersion: config.bedrockGuardrailVersion, trace: "disabled" };
  }
  const res = await bedrockClient().send(new ConverseCommand(input), { abortSignal: AbortSignal.timeout(config.llmTimeoutMs) });
  if (res.stopReason === "guardrail_intervened") throw new Error("Bedrock guardrail blocked this request");
  if (res.stopReason === "max_tokens") throw new Error("Bedrock reply was cut off (maxTokens too low)");
  const blocks = res.output?.message?.content || [];
  const tool = blocks.find((b: any) => b.toolUse)?.toolUse;
  if (tool?.input && typeof tool.input === "object") return tool.input;
  // Some models answer in text even when a tool is forced; accept a JSON object in the text.
  const text = blocks.map((b: any) => b.text || "").join("").trim();
  const m = /\{[\s\S]*\}/.exec(text);
  if (m) return JSON.parse(m[0]);
  throw new Error("Bedrock returned no structured output");
}

/** Errors that will not go away by retrying (bad credentials, no model access, wrong model id). */
export function isConfigError(err: any): boolean {
  const name = String(err?.name || "");
  const msg = String(err?.message || "");
  if (name === "ValidationException") return /model|inference profile|on-demand|throughput|tool/i.test(msg);
  return [
    "AccessDeniedException",
    "UnrecognizedClientException",
    "ExpiredTokenException",
    "InvalidSignatureException",
    "CredentialsProviderError",
    "ResourceNotFoundException",
  ].includes(name) || /could not load credentials|token has expired|session has expired/i.test(msg);
}
