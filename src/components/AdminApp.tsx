// Admin console, served at /admin. It is not linked from the normal app. Hiding the URL is not the
// protection: the server refuses every /api/admin call from a non-admin session.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldCheck, Users, UserX, MessageSquareText, LogOut, RefreshCw, KeyRound, Trash2, Search, ScrollText, ArrowLeft, Copy, Check, X, AlertTriangle } from "lucide-react";
import type { AccessRole, AdminOverview, AdminUserRow, AuditEntry, EngineStatus, UserProfile } from "../types";
import { login, logout as apiLogout, restoreSession } from "../services/auth";
import { fetchEngineStatus, setUnauthorizedHandler } from "../services/api";
import { adminApi } from "../services/admin";
import { ForcedPasswordChange } from "./ChangePasswordForm";

const inputCls = "w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-900";
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Never");

const ACTION_LABEL: Record<string, string> = {
  "auth.register": "Registered",
  "auth.login": "Logged in",
  "auth.login_failed": "Failed login",
  "auth.password_changed": "Changed password",
  "admin.role_changed": "Role changed",
  "admin.user_disabled": "Account disabled",
  "admin.user_enabled": "Account enabled",
  "admin.password_reset": "Password reset",
  "admin.user_deleted": "Account deleted",
  "system.admin_bootstrap": "First admin set up",
};

export default function AdminApp() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const signOutLocal = useCallback((message?: string) => {
    setUser(null);
    setNotice(message || null);
  }, []);

  useEffect(() => setUnauthorizedHandler((m) => signOutLocal(m)), [signOutLocal]);

  useEffect(() => {
    document.title = "Admin console · AI Customer Feedback Analyzer";
    restoreSession().then((s) => {
      setUser(s?.user ?? null);
      setBooting(false);
    });
  }, []);

  const handleLogout = async () => {
    await apiLogout();
    signOutLocal();
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-400 text-sm gap-2">
        <RefreshCw className="w-4 h-4 animate-spin" /> Loading...
      </div>
    );
  }
  if (!user) return <AdminLogin notice={notice} onSignedIn={(u) => { setNotice(null); setUser(u); }} />;
  if (user.accessRole !== "admin") {
    return (
      <Centered>
        <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
        <h1 className="text-lg font-extrabold text-white text-center">No administrator access</h1>
        <p className="text-sm text-slate-400 text-center">
          You are signed in as <span className="text-slate-200 font-semibold">{user.email}</span>, which is not an administrator account.
        </p>
        <div className="flex flex-col gap-2">
          <button onClick={handleLogout} className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold">Sign in with another account</button>
          <a href="/#overview" className="w-full py-2.5 rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 text-sm font-bold text-center">Back to the dashboard</a>
        </div>
      </Centered>
    );
  }
  return (
    <>
      <AdminConsole user={user} onLogout={handleLogout} onLostAccess={() => restoreSession().then((s) => setUser(s?.user ?? null))} />
      {user.mustChangePassword && <ForcedPasswordChange user={user} onChanged={setUser} onLogout={handleLogout} />}
    </>
  );
}

const Centered: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
    <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-7 space-y-5">{children}</div>
  </div>
);

function AdminLogin({ notice, onSignedIn }: { notice: string | null; onSignedIn: (u: UserProfile) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<EngineStatus | null>(null);

  useEffect(() => {
    fetchEngineStatus().then(setStatus, () => undefined);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = await login(email, password, true);
      onSignedIn(s.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const demo = status?.demo?.admin ? status.demo : null;
  return (
    <Centered>
      <div className="text-center space-y-2">
        <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center mx-auto">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-extrabold text-white">Administrator sign-in</h1>
        <p className="text-xs text-slate-400">Only administrator accounts can sign in here.</p>
      </div>
      {notice && <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">{notice}</div>}
      <form onSubmit={submit} className="space-y-3">
        <input id="admin-email" type="email" autoComplete="username" placeholder="Email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input id="admin-password" type="password" autoComplete="current-password" placeholder="Password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p id="admin-login-error" className="text-xs text-rose-400 font-semibold">{error}</p>}
        <button id="admin-login-btn" type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-bold">
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
      {demo && (
        <button
          id="admin-fill-demo"
          onClick={() => { setEmail(demo.email); setPassword(demo.password); }}
          className="w-full text-[11px] text-slate-400 hover:text-slate-200 border border-dashed border-slate-700 rounded-xl py-2"
        >
          Development only: fill in the demo admin account
        </button>
      )}
      <a href="/" className="block text-center text-[11px] text-slate-500 hover:text-slate-300">Back to the website</a>
    </Centered>
  );
}

type Confirm = { title: string; body: string; label: string; danger?: boolean; run: () => Promise<void> };

function AdminConsole({ user, onLogout, onLostAccess }: { user: UserProfile; onLogout: () => void; onLostAccess: () => void }) {
  const [tab, setTab] = useState<"users" | "audit">("users");
  const [data, setData] = useState<AdminOverview | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [tempPassword, setTempPassword] = useState<{ email: string; password: string } | null>(null);

  const handleError = useCallback(
    (err: any) => {
      setError(err.message);
      if (err.status === 403) onLostAccess(); // e.g. another admin removed our admin role
    },
    [onLostAccess]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [o, a] = await Promise.all([adminApi.overview(), adminApi.audit(300)]);
      setData(o);
      setAuditEntries(a);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  }, [handleError]);

  useEffect(() => {
    if (!user.mustChangePassword) load();
  }, [load, user.mustChangePassword]);

  const act = (c: Confirm) => setConfirm(c);
  const runConfirm = async () => {
    if (!confirm) return;
    const c = confirm;
    setConfirm(null);
    setError(null);
    setSuccess(null);
    try {
      await c.run();
      await load();
    } catch (err) {
      handleError(err);
    }
  };

  const changeRole = (u: AdminUserRow, role: AccessRole) =>
    act({
      title: role === "admin" ? `Make ${u.name} an administrator?` : `Remove administrator access from ${u.name}?`,
      body:
        role === "admin"
          ? `${u.email} will be able to manage every account, reset passwords, delete users and read the audit log.`
          : `${u.email} will become a normal user and lose access to this console.`,
      label: role === "admin" ? "Make administrator" : "Make normal user",
      danger: role === "user",
      run: async () => {
        await adminApi.setRole(u.id, role);
        setSuccess(`${u.email} is now ${role === "admin" ? "an administrator" : "a normal user"}.`);
      },
    });

  const toggleDisabled = (u: AdminUserRow) =>
    act({
      title: u.disabled ? `Enable ${u.name}?` : `Disable ${u.name}?`,
      body: u.disabled ? `${u.email} will be able to log in again.` : `${u.email} will be signed out everywhere and cannot log in until enabled again. Their feedback is kept.`,
      label: u.disabled ? "Enable account" : "Disable account",
      danger: !u.disabled,
      run: async () => {
        await adminApi.setDisabled(u.id, !u.disabled);
        setSuccess(`${u.email} is now ${u.disabled ? "enabled" : "disabled"}.`);
      },
    });

  const resetPassword = (u: AdminUserRow) =>
    act({
      title: `Reset the password of ${u.name}?`,
      body: `${u.email} will be signed out everywhere. You will get a one-time password to pass on; they must choose a new password when they next log in.`,
      label: "Reset password",
      run: async () => {
        const r = await adminApi.resetPassword(u.id);
        setTempPassword({ email: u.email, password: r.temporaryPassword });
      },
    });

  const deleteUser = (u: AdminUserRow) =>
    act({
      title: `Delete ${u.name}?`,
      body: `This permanently deletes ${u.email} and their ${u.feedbackCount} stored review(s). It cannot be undone.`,
      label: "Delete account",
      danger: true,
      run: async () => {
        await adminApi.remove(u.id);
        setSuccess(`${u.email} was deleted.`);
      },
    });

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.users || []).filter((u) => !q || `${u.name} ${u.email} ${u.company} ${u.role}`.toLowerCase().includes(q));
  }, [data, query]);

  const t = data?.totals;
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 bg-slate-950 text-white px-4 sm:px-6 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center">
            <ShieldCheck className="w-4.5 h-4.5" />
          </div>
          <div>
            <div className="text-sm font-extrabold leading-tight">Admin console</div>
            <div className="text-[10px] text-slate-400 leading-tight">AI Customer Feedback Analyzer</div>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 text-xs">
          <span className="hidden sm:inline text-slate-400">{user.email}</span>
          <a href="/#overview" className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 flex items-center gap-1.5 font-semibold">
            <ArrowLeft className="w-3.5 h-3.5" /> Dashboard
          </a>
          <button id="admin-logout-btn" onClick={onLogout} className="px-3 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 flex items-center gap-1.5 font-semibold">
            <LogOut className="w-3.5 h-3.5" /> Log out
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: "Accounts", value: t?.users, icon: Users, cls: "text-indigo-600 bg-indigo-50" },
            { label: "Administrators", value: t?.admins, icon: ShieldCheck, cls: "text-emerald-600 bg-emerald-50" },
            { label: "Disabled", value: t?.disabled, icon: UserX, cls: "text-rose-600 bg-rose-50" },
            { label: "Stored reviews", value: t?.feedback, icon: MessageSquareText, cls: "text-amber-600 bg-amber-50" },
          ].map((c) => (
            <div key={c.label} className="p-4 bg-white rounded-2xl border border-slate-200 flex items-center gap-3">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${c.cls}`}>
                <c.icon className="w-4.5 h-4.5" />
              </div>
              <div>
                <div className="text-xl font-black">{c.value ?? "–"}</div>
                <div className="text-[11px] text-slate-500 font-semibold">{c.label}</div>
              </div>
            </div>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between" role="alert">
            <span id="admin-error">{error}</span>
            <button onClick={() => setError(null)} aria-label="Dismiss"><X className="w-4 h-4" /></button>
          </div>
        )}
        {success && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center justify-between" role="status">
            <span>{success}</span>
            <button onClick={() => setSuccess(null)} aria-label="Dismiss"><X className="w-4 h-4" /></button>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button id="admin-tab-users" onClick={() => setTab("users")} className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${tab === "users" ? "bg-white shadow-xs text-slate-900" : "text-slate-500"}`}>
                <Users className="w-3.5 h-3.5" /> Users
              </button>
              <button id="admin-tab-audit" onClick={() => setTab("audit")} className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${tab === "audit" ? "bg-white shadow-xs text-slate-900" : "text-slate-500"}`}>
                <ScrollText className="w-3.5 h-3.5" /> Audit log
              </button>
            </div>
            <div className="flex items-center gap-2">
              {tab === "users" && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search accounts" className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg w-52" />
                </div>
              )}
              <button onClick={load} disabled={loading} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50">
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
              </button>
            </div>
          </div>

          {tab === "users" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs" id="admin-users-table">
                <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
                  <tr>
                    <th className="text-left font-bold px-4 py-2.5">Account</th>
                    <th className="text-left font-bold px-3 py-2.5">Access</th>
                    <th className="text-left font-bold px-3 py-2.5">Status</th>
                    <th className="text-right font-bold px-3 py-2.5">Reviews</th>
                    <th className="text-left font-bold px-3 py-2.5">Last login</th>
                    <th className="text-right font-bold px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((u) => {
                    const self = u.email === user.email;
                    return (
                      <tr key={u.id} data-email={u.email} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            {u.name} {self && <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px]">You</span>}
                          </div>
                          <div className="text-slate-500">{u.email}</div>
                          <div className="text-[10px] text-slate-400">{[u.role, u.company].filter(Boolean).join(" · ")} · joined {fmt(u.createdAt)}</div>
                        </td>
                        <td className="px-3 py-3">
                          <select
                            aria-label={`Access for ${u.email}`}
                            value={u.accessRole}
                            disabled={self}
                            title={self ? "You cannot change your own access" : undefined}
                            onChange={(e) => changeRole(u, e.target.value as AccessRole)}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${u.accessRole === "admin" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-slate-50 border-slate-200 text-slate-700"} disabled:opacity-70`}
                          >
                            <option value="user">User</option>
                            <option value="admin">Admin</option>
                          </select>
                        </td>
                        <td className="px-3 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${u.disabled ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{u.disabled ? "Disabled" : "Active"}</span>
                          {u.mustChangePassword && <div className="text-[10px] text-amber-600 mt-1">Must change password</div>}
                          {!u.disabled && u.activeSessions > 0 && <div className="text-[10px] text-slate-400 mt-1">{u.activeSessions} active session(s)</div>}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold">{u.feedbackCount}</td>
                        <td className="px-3 py-3 text-slate-500">{fmt(u.lastLoginAt)}</td>
                        <td className="px-4 py-3">
                          {self ? (
                            <div className="text-right text-[10px] text-slate-400">Change your password in Settings</div>
                          ) : (
                            <div className="flex justify-end gap-1.5">
                              <button onClick={() => toggleDisabled(u)} className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${u.disabled ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50" : "border-slate-200 text-slate-700 hover:bg-slate-100"}`}>
                                {u.disabled ? "Enable" : "Disable"}
                              </button>
                              <button onClick={() => resetPassword(u)} className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold flex items-center gap-1">
                                <KeyRound className="w-3 h-3" /> Reset password
                              </button>
                              <button onClick={() => deleteUser(u)} aria-label={`Delete ${u.email}`} className="px-2 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {data && rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">No accounts match "{query}".</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs" id="admin-audit-table">
                <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
                  <tr>
                    <th className="text-left font-bold px-4 py-2.5">When</th>
                    <th className="text-left font-bold px-3 py-2.5">Event</th>
                    <th className="text-left font-bold px-3 py-2.5">By</th>
                    <th className="text-left font-bold px-3 py-2.5">Account</th>
                    <th className="text-left font-bold px-3 py-2.5">Details</th>
                    <th className="text-left font-bold px-4 py-2.5">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(auditEntries || []).map((e) => (
                    <tr key={e.id}>
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{fmt(e.at)}</td>
                      <td className="px-3 py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${e.action === "auth.login_failed" || e.action === "admin.user_deleted" || e.action === "admin.user_disabled" ? "bg-rose-50 text-rose-700" : e.action.startsWith("admin.") || e.action.startsWith("system.") ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"}`}>
                          {ACTION_LABEL[e.action] || e.action}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{e.actorEmail || (e.action.startsWith("auth.") ? "-" : "System / command line")}</td>
                      <td className="px-3 py-2.5">{e.targetEmail || "-"}</td>
                      <td className="px-3 py-2.5 text-slate-500">{e.detail || ""}</td>
                      <td className="px-4 py-2.5 text-slate-400 font-mono">{e.ip || ""}</td>
                    </tr>
                  ))}
                  {auditEntries && auditEntries.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">No events yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="text-[11px] text-slate-400">
          Administrators can manage accounts but cannot read other users' reviews. You cannot change, disable or delete your own account here, and the last active administrator cannot be removed.
        </p>
      </main>

      {confirm && (
        <Modal onClose={() => setConfirm(null)} title={confirm.title}>
          <p className="text-xs text-slate-600">{confirm.body}</p>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setConfirm(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button id="admin-confirm-btn" onClick={runConfirm} className={`px-4 py-2 rounded-xl text-xs font-bold text-white ${confirm.danger ? "bg-rose-600 hover:bg-rose-700" : "bg-indigo-600 hover:bg-indigo-700"}`}>
              {confirm.label}
            </button>
          </div>
        </Modal>
      )}
      {tempPassword && <TempPasswordModal {...tempPassword} onClose={() => setTempPassword(null)} />}
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function TempPasswordModal({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(password).catch(() => undefined);
    setCopied(true);
  };
  return (
    <Modal title="Temporary password" onClose={onClose}>
      <p className="text-xs text-slate-600">
        Give this one-time password to <span className="font-semibold">{email}</span> through a safe channel. It is shown only once. They will be asked to choose a new password when they log in.
      </p>
      <div className="flex items-center gap-2">
        <code id="admin-temp-password" className="flex-1 px-3 py-2.5 rounded-xl bg-slate-900 text-emerald-300 font-mono text-sm tracking-wider text-center select-all">{password}</code>
        <button onClick={copy} className="px-3 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50" aria-label="Copy password">
          {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-600" />}
        </button>
      </div>
      <div className="flex justify-end pt-1">
        <button id="admin-temp-done" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Done</button>
      </div>
    </Modal>
  );
}
