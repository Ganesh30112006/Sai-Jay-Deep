import type { AnalysisResponse, FeedbackItem, InsightsResponse, EngineStatus } from "../types";
import type { ParsedFeedbackRow } from "../lib/csv";
import { toCSV } from "../lib/csv";
import { statusOf, SOURCE_LABEL } from "../lib/stats";
import type { UserPreferences } from "../types";

export { parseFeedbackCSV } from "../lib/csv";

const TOKEN_KEY = "feedback_ai_auth_token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

let onUnauthorized: ((message: string) => void) | null = null;
/** App registers a handler that logs the user out when the server says the session is invalid. */
export function setUnauthorizedHandler(fn: (message: string) => void) {
  onUnauthorized = fn;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = tokenStore.get();
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new ApiError("Cannot reach the server. Please check that it is running and try again.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith("/api/auth/login")) onUnauthorized?.(data?.error || "Your session has expired. Please log in again.");
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export function analyzeSingleFeedback(feedbackText: string): Promise<AnalysisResponse> {
  return apiFetch("/api/analyze-single", { method: "POST", body: JSON.stringify({ feedbackText }) });
}

// Rows are sent in small chunks so each request finishes well inside proxy timeouts (CloudFront and
// load balancers close origin requests after about 60 seconds).
const BATCH_CHUNK = 20;

export async function analyzeBatchFeedbacks(rows: ParsedFeedbackRow[]): Promise<{ results: FeedbackItem[]; sources: Record<string, number> }> {
  const results: FeedbackItem[] = [];
  const sources: Record<string, number> = {};
  for (let i = 0; i < rows.length; i += BATCH_CHUNK) {
    const part = await apiFetch<{ results: FeedbackItem[]; sources: Record<string, number> }>("/api/analyze-batch", {
      method: "POST",
      body: JSON.stringify({ items: rows.slice(i, i + BATCH_CHUNK) }),
    });
    results.push(...part.results);
    for (const [k, v] of Object.entries(part.sources)) sources[k] = (sources[k] || 0) + v;
  }
  return { results, sources };
}

export const feedbackApi = {
  list: () => apiFetch<{ items: FeedbackItem[] }>("/api/feedback").then((r) => r.items),
  save: (items: FeedbackItem[]) => apiFetch<{ items: FeedbackItem[] }>("/api/feedback", { method: "POST", body: JSON.stringify({ items }) }).then((r) => r.items),
  loadSample: () => apiFetch<{ items: FeedbackItem[] }>("/api/feedback/sample", { method: "POST" }).then((r) => r.items),
  remove: (id: string) => apiFetch(`/api/feedback/${encodeURIComponent(id)}`, { method: "DELETE" }),
  clear: () => apiFetch("/api/feedback", { method: "DELETE" }),
};

export function fetchAiInsights(): Promise<InsightsResponse> {
  return apiFetch("/api/generate-insights", { method: "POST", body: "{}" });
}

export function fetchEngineStatus(): Promise<EngineStatus> {
  return apiFetch("/api/health");
}

export function exportFeedbacksToCSV(feedbacks: FeedbackItem[], prefs: UserPreferences, filename?: string) {
  const headers = ["Customer", "Feedback", "Sentiment", "Confidence", "Topics", "Keywords", "Date", "Status", "Engine", "Summary", "Recommendation"];
  const rows = feedbacks.map((f) => [
    f.customerName,
    f.feedbackText,
    f.sentiment,
    `${f.confidence}%`,
    f.topics.join("; "),
    f.keywords.join("; "),
    f.createdAt,
    statusOf(f, prefs),
    SOURCE_LABEL[f.source || "unknown"],
    f.summary,
    f.actionRecommendation || "",
  ]);
  const blob = new Blob(["﻿" + toCSV(headers, rows)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename || `customer_feedback_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
