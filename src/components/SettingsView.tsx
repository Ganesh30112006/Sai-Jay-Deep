import React, { useState, useEffect } from "react";
import { UserProfile, UserPreferences, EngineStatus } from "../types";
import { updateProfile } from "../services/auth";
import { User, Sliders, Cpu, GraduationCap, Check, Save, LogOut, Trash2, AlertCircle, KeyRound } from "lucide-react";
import { llmLabel } from "../lib/stats";
import { ChangePasswordForm } from "./ChangePasswordForm";

interface Props {
  user: UserProfile;
  preferences: UserPreferences;
  engineStatus: EngineStatus | null;
  feedbackCount: number;
  onUpdateUser: (user: UserProfile) => void;
  onUpdatePreferences: (prefs: UserPreferences) => Promise<void>;
  onClearData: () => Promise<void>;
  onLogout: () => void;
}

const inputCls = "w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 text-slate-900";

export const SettingsView: React.FC<Props> = ({ user, preferences, engineStatus, feedbackCount, onUpdateUser, onUpdatePreferences, onClearData, onLogout }) => {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState(user.role);
  const [company, setCompany] = useState(user.company);
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [threshold, setThreshold] = useState(preferences.confidenceThreshold);
  const [autoFlag, setAutoFlag] = useState(preferences.autoFlagComplaints);
  const [prefsMsg, setPrefsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setThreshold(preferences.confidenceThreshold);
    setAutoFlag(preferences.autoFlagComplaints);
  }, [preferences]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const r = await updateProfile({ name, email, role, company });
      onUpdateUser(r.user);
      setProfileMsg({ ok: true, text: "Profile saved. Use the new email next time you log in." });
    } catch (err: any) {
      setProfileMsg({ ok: false, text: err.message });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePrefs = async () => {
    setPrefsMsg(null);
    try {
      await onUpdatePreferences({ confidenceThreshold: threshold, autoFlagComplaints: autoFlag });
      setPrefsMsg({ ok: true, text: "Preferences saved." });
    } catch (err: any) {
      setPrefsMsg({ ok: false, text: err.message });
    }
  };

  const llm = engineStatus?.llm;
  const llmName = llmLabel(llm, false);
  const local = engineStatus?.localModel;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">Settings</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">Your profile, review preferences and the status of the analysis engines.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          {/* Profile */}
          <div className="p-5 sm:p-6 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <User className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Profile</h2>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block text-xs font-semibold text-slate-700">
                  Full Name
                  <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Email (used to log in)
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Job Role
                  <input type="text" value={role} onChange={(e) => setRole(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Company
                  <input type="text" value={company} onChange={(e) => setCompany(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              </div>
              <div className="pt-2 flex items-center justify-between gap-3">
                {profileMsg && (
                  <span className={`text-xs font-bold flex items-center gap-1 ${profileMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>
                    {profileMsg.ok ? <Check className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />} {profileMsg.text}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="ml-auto px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingProfile ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>

          {/* Password */}
          <div className="p-5 sm:p-6 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <KeyRound className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Password</h2>
            </div>
            <ChangePasswordForm onChanged={onUpdateUser} />
          </div>

          {/* Review preferences */}
          <div className="p-5 sm:p-6 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <Sliders className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Review Preferences</h2>
            </div>
            <div>
              <div className="flex justify-between items-center text-xs font-semibold text-slate-700 mb-1">
                <span>Confidence threshold</span>
                <span className="text-indigo-600 font-bold">{threshold}%</span>
              </div>
              <input type="range" min="0" max="95" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-full accent-indigo-600 cursor-pointer" />
              <span className="text-[11px] text-slate-400 mt-1 block">
                Results below this confidence get the status "Needs Review" in the feedback table and exports.
              </span>
            </div>
            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input type="checkbox" checked={autoFlag} onChange={(e) => setAutoFlag(e.target.checked)} className="rounded border-slate-300 text-indigo-600" />
              <span>Mark negative feedback (complaints) with the status "Flagged"</span>
            </label>
            <div className="flex items-center justify-between gap-3">
              {prefsMsg && <span className={`text-xs font-bold ${prefsMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>{prefsMsg.text}</span>}
              <button onClick={handleSavePrefs} className="ml-auto px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5">
                <Save className="w-3.5 h-3.5" /> Save Preferences
              </button>
            </div>
          </div>

          {/* Engines */}
          <div className="p-5 sm:p-6 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <Cpu className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Analysis Engines</h2>
            </div>
            <div className="text-xs text-slate-700 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{llmName || "Cloud AI model"} (main engine)</span>
                <span className={`px-2 py-0.5 rounded font-bold text-[11px] ${llm?.available ? "bg-emerald-50 text-emerald-700" : llm?.configured ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>
                  {llm?.available ? `Active: ${llm.model}` : llm?.configured ? "Paused after an error" : "Not configured"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold">Local AI model (fallback)</span>
                <span className={`px-2 py-0.5 rounded font-bold text-[11px] ${local?.state === "ready" ? "bg-emerald-50 text-emerald-700" : local?.state === "error" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>
                  {local ? { ready: "Ready", loading: "Loading...", idle: "Not loaded yet", error: "Failed to load" }[local.state] : "Unknown"}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {llm?.configured
                  ? `Each review is sent to ${llmName}${llm.region ? ` in ${llm.region}` : ""}. If a call fails, that review is analysed by the local model instead.${llm.available ? "" : " The cloud model is paused for a few minutes after a credentials or model-access error; see the server log."}`
                  : "Set AWS_REGION (for AWS Bedrock) or GEMINI_API_KEY on the server to use a cloud model. Until then, all reviews are analysed by the local model."}{" "}
                Local model: {local?.name || "-"} (a RoBERTa model trained on tweets for positive, neutral and negative sentiment). The engine used is shown on every result.
              </p>
              {local?.state === "error" && <p className="text-[11px] text-rose-600">Error: {local.error}</p>}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="p-5 sm:p-6 bg-slate-900 text-white rounded-2xl shadow-md space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
              <GraduationCap className="w-5 h-5 text-indigo-400" />
              <div>
                <h2 className="text-sm font-bold text-slate-100">Project Details</h2>
                <div className="text-[10px] text-indigo-300">Final-year B.Tech / M.Tech project</div>
              </div>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Project Name</span>
                <span className="font-bold text-slate-100">AI Customer Feedback Analyzer</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Domain</span>
                <span className="text-slate-200">Artificial Intelligence and Natural Language Processing (NLP)</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Objective</span>
                <p className="text-slate-300 text-[11px] leading-relaxed mt-0.5">
                  Turn unstructured customer feedback into sentiment, topics, keywords and suggested actions that a business can act on.
                </p>
              </div>
              <div className="pt-2 border-t border-slate-800">
                <span className="text-slate-400 block text-[10px] uppercase font-bold mb-1.5">Technology Stack</span>
                <div className="flex flex-wrap gap-1.5">
                  {["React 19", "TypeScript", "Vite", "Tailwind CSS", "Recharts", "Express.js", "Node.js", "AWS Bedrock", "Amazon Nova", "Transformers.js", "RoBERTa"].map((tech) => (
                    <span key={tech} className="px-2 py-0.5 rounded bg-slate-800 text-[10px] text-indigo-200 border border-slate-700">
                      {tech}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-xs">
              <Trash2 className="w-4 h-4 text-rose-600" />
              <span>Your Data</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">You have {feedbackCount} stored review{feedbackCount === 1 ? "" : "s"}. Deleting them cannot be undone.</p>
            {confirmClear ? (
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    await onClearData();
                    setConfirmClear(false);
                  }}
                  className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                >
                  Yes, delete all
                </button>
                <button onClick={() => setConfirmClear(false)} className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700">
                  Cancel
                </button>
              </div>
            ) : (
              <button
                disabled={feedbackCount === 0}
                onClick={() => setConfirmClear(true)}
                className="w-full py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold disabled:opacity-50"
              >
                Delete all my feedback
              </button>
            )}
          </div>

          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-xs">
              <LogOut className="w-4 h-4 text-rose-600" />
              <span>Session</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">Logging out ends this session on the server.</p>
            <button
              type="button"
              id="settings-logout-btn"
              onClick={onLogout}
              className="w-full py-2.5 px-4 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Log out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
