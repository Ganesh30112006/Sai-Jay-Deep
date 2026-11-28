import React, { useState } from "react";
import { KeyRound } from "lucide-react";
import { changePassword } from "../services/auth";
import type { UserProfile } from "../types";

const inputCls = "w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-900";

interface Props {
  onChanged: (user: UserProfile) => void;
  /** Label for the current-password field (after an admin reset it is the temporary password). */
  currentLabel?: string;
  submitLabel?: string;
}

/** Current + new + confirm. Used in Settings and in the forced "choose a new password" screen. */
export const ChangePasswordForm: React.FC<Props> = ({ onChanged, currentLabel = "Current password", submitLabel = "Change password" }) => {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (next.length < 8) return setMsg({ ok: false, text: "The new password must be at least 8 characters long." });
    if (next !== confirm) return setMsg({ ok: false, text: "The two new passwords do not match." });
    setBusy(true);
    try {
      const r = await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setMsg({ ok: true, text: r.signedOutSessions ? `Password changed. ${r.signedOutSessions} other session(s) were signed out.` : "Password changed." });
      onChanged(r.user);
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="pw-current">{currentLabel}</label>
        <input id="pw-current" type="password" autoComplete="current-password" className={inputCls} value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="pw-new">New password</label>
          <input id="pw-new" type="password" autoComplete="new-password" minLength={8} className={inputCls} value={next} onChange={(e) => setNext(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="pw-confirm">Repeat new password</label>
          <input id="pw-confirm" type="password" autoComplete="new-password" minLength={8} className={inputCls} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </div>
      </div>
      {msg && <p className={`text-[11px] font-semibold ${msg.ok ? "text-emerald-600" : "text-rose-600"}`}>{msg.text}</p>}
      <div className="flex justify-end">
        <button type="submit" disabled={busy} id="change-password-btn" className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5" /> {busy ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
};

/** Full-screen gate shown after an admin reset: the only options are choosing a new password or logging out. */
export const ForcedPasswordChange: React.FC<{ user: UserProfile; onChanged: (u: UserProfile) => void; onLogout: () => void }> = ({ user, onChanged, onLogout }) => (
  <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="forced-pw-title">
    <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6 space-y-4">
      <div>
        <h2 id="forced-pw-title" className="text-base font-extrabold text-slate-900">Choose a new password</h2>
        <p className="text-xs text-slate-500 mt-1">
          An administrator reset the password for <span className="font-semibold">{user.email}</span>. Enter the temporary password you were given, then choose your own.
        </p>
      </div>
      <ChangePasswordForm onChanged={onChanged} currentLabel="Temporary password" submitLabel="Save new password" />
      <button onClick={onLogout} className="text-[11px] text-slate-500 hover:text-slate-800 underline">Log out instead</button>
    </div>
  </div>
);
