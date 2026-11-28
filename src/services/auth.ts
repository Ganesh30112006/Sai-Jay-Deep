// Browser side of authentication. All checks happen on the server; the browser only keeps the
// session token (never a password) and asks the server who the user is.
import type { UserProfile, UserPreferences } from "../types";
import { apiFetch, tokenStore } from "./api";

export interface SessionInfo {
  token: string;
  user: UserProfile;
  preferences: UserPreferences;
}

export async function registerUser(params: { name: string; email: string; password: string; role?: string; company?: string }): Promise<void> {
  await apiFetch("/api/auth/register", { method: "POST", body: JSON.stringify(params) });
}

/** `adminOnly`: used by the /admin sign-in page; the server refuses non-admin accounts without creating a session. */
export async function login(email: string, password: string, adminOnly = false): Promise<SessionInfo> {
  const r = await apiFetch<{ token: string; user: UserProfile; preferences: UserPreferences }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password, ...(adminOnly ? { adminOnly: true } : {}) }),
  });
  tokenStore.set(r.token);
  return r;
}

/** Validates the stored token with the server. Returns null if there is no valid session. */
export async function restoreSession(): Promise<SessionInfo | null> {
  const token = tokenStore.get();
  if (!token) return null;
  try {
    const r = await apiFetch<{ user: UserProfile; preferences: UserPreferences }>("/api/auth/me");
    return { token, ...r };
  } catch {
    tokenStore.clear();
    return null;
  }
}

export async function logout(): Promise<void> {
  try {
    await apiFetch("/api/auth/logout", { method: "POST" });
  } catch {
    // The token is removed locally either way.
  }
  tokenStore.clear();
}

export function updateProfile(profile: UserProfile): Promise<{ user: UserProfile }> {
  return apiFetch("/api/auth/profile", { method: "PATCH", body: JSON.stringify(profile) });
}

export function updatePreferences(prefs: UserPreferences): Promise<{ preferences: UserPreferences }> {
  return apiFetch("/api/auth/preferences", { method: "PATCH", body: JSON.stringify(prefs) });
}

export function hasStoredToken(): boolean {
  return !!tokenStore.get();
}

/** Changes your own password. Other sessions are signed out; this one stays signed in. */
export function changePassword(currentPassword: string, newPassword: string): Promise<{ user: UserProfile; signedOutSessions: number }> {
  return apiFetch("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) });
}
