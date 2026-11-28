export type SentimentType = "Positive" | "Negative" | "Neutral";

/** Which engine produced a result. Shown in the UI and in CSV exports. */
export type AnalysisSource = "bedrock" | "gemini" | "local-model" | "sample-data";

export type FeedbackStatus = "Analyzed" | "Flagged" | "Needs Review";

export interface FeedbackItem {
  id: string;
  customerName: string;
  customerEmail?: string;
  feedbackText: string;
  sentiment: SentimentType;
  confidence: number;
  topics: string[];
  keywords: string[];
  summary: string;
  complaintDetected?: boolean;
  complaintCategory?: string | null;
  actionRecommendation?: string;
  createdAt: string; // YYYY-MM-DD
  /** Stored value is advisory; the UI derives the live status from user preferences (see lib/status). */
  status: FeedbackStatus;
  rating?: number;
  source?: AnalysisSource;
  modelName?: string;
}

export interface AnalysisResponse {
  sentiment: SentimentType;
  confidence: number;
  topics: string[];
  keywords: string[];
  summary: string;
  complaintDetected: boolean;
  complaintCategory: string | null;
  actionRecommendation: string;
  source: AnalysisSource;
  modelName: string;
}

export interface InsightItem {
  id: string;
  title: string;
  impact: "High" | "Medium" | "Low";
  relatedSentiment: SentimentType;
  trend: string;
  recommendation: string;
  topic: string;
  category?: string;
  description?: string;
  metric?: string;
}

export interface InsightsResponse {
  insights: InsightItem[];
  source: "bedrock" | "gemini" | "rules";
  basedOn: number; // number of feedback items the insights were computed from
}

/**
 * Access level, enforced on the server.
 * - admin: everything a user can do, plus managing accounts (roles, disable, password reset, delete) and the audit log.
 * - user:  analyse, view and manage only their own feedback.
 */
export type AccessRole = "admin" | "user";

export interface UserProfile {
  name: string;
  email: string;
  /** Job title shown on the profile. A label only; it grants nothing (see accessRole). */
  role: string;
  company: string;
  /** Read-only on the client; only an admin can change it, through the admin API. */
  accessRole?: AccessRole;
  /** Set after an admin reset the password; the user must choose a new one before doing anything else. */
  mustChangePassword?: boolean;
  avatarUrl?: string;
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  company: string;
  accessRole: AccessRole;
  disabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  feedbackCount: number;
  activeSessions: number;
}

export interface AdminOverview {
  users: AdminUserRow[];
  totals: { users: number; admins: number; disabled: number; feedback: number };
}

export type AuditAction =
  | "auth.register"
  | "auth.login"
  | "auth.login_failed"
  | "auth.password_changed"
  | "admin.role_changed"
  | "admin.user_disabled"
  | "admin.user_enabled"
  | "admin.password_reset"
  | "admin.user_deleted"
  | "system.admin_bootstrap";

export interface AuditEntry {
  id: string;
  at: string; // ISO time
  action: AuditAction;
  actorId: string | null;
  actorEmail: string | null;
  targetId?: string;
  targetEmail?: string;
  detail?: string;
  ip?: string;
}

export interface UserPreferences {
  /** Results below this confidence (0-100) are marked "Needs Review". */
  confidenceThreshold: number;
  /** When on, negative feedback is marked "Flagged". */
  autoFlagComplaints: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  confidenceThreshold: 60,
  autoFlagComplaints: true,
};

export interface EngineStatus {
  /** Cloud LLM: Amazon Bedrock or Google Gemini. `available` is false while it is paused after a configuration error. */
  llm: { provider: "bedrock" | "gemini" | "none"; configured: boolean; available: boolean; model: string | null; region?: string; lastError?: string };
  localModel: { name: string; state: "idle" | "loading" | "ready" | "error"; error?: string };
  demoAccount: boolean;
  /** Present only when the server has the demo login switched on (DEMO_ACCOUNT). */
  demo?: { email: string; password: string; admin?: boolean };
}
