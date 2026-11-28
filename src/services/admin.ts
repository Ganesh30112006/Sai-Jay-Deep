// Admin console API. The server checks the admin role on every call; this file only wraps the requests.
import type { AccessRole, AdminOverview, AuditEntry } from "../types";
import { apiFetch } from "./api";

export const adminApi = {
  overview: () => apiFetch<AdminOverview>("/api/admin/overview"),
  setRole: (id: string, accessRole: AccessRole) =>
    apiFetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ accessRole }) }),
  setDisabled: (id: string, disabled: boolean) =>
    apiFetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ disabled }) }),
  resetPassword: (id: string) =>
    apiFetch<{ temporaryPassword: string }>(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, { method: "POST", body: "{}" }),
  remove: (id: string) => apiFetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
  audit: (limit = 200) => apiFetch<{ entries: AuditEntry[] }>(`/api/admin/audit?limit=${limit}`).then((r) => r.entries),
};
