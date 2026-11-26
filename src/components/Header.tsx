import React, { useState } from "react";
import { UserProfile, FeedbackItem, UserPreferences, EngineStatus } from "../types";
import { statusOf, toDay, llmLabel } from "../lib/stats";
import {
  Sparkles,
  Bell,
  Search,
  Menu,
  X,
  ExternalLink,
  AlertTriangle,
  FileText,
  User,
  LogOut,
  ChevronDown,
} from "lucide-react";

interface Props {
  user: UserProfile | null;
  feedbacks: FeedbackItem[];
  preferences: UserPreferences;
  engineStatus: EngineStatus | null;
  onNavigate: (view: string) => void;
  onSelectFeedback: (item: FeedbackItem) => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onGoToLanding: () => void;
  onToggleSidebar: () => void;
  isSidebarOpen: boolean;
  onQuickSearch: (query: string) => void;
}

export const Header: React.FC<Props> = ({
  user,
  feedbacks,
  preferences,
  engineStatus,
  onNavigate,
  onSelectFeedback,
  onOpenAuth,
  onLogout,
  onGoToLanding,
  onToggleSidebar,
  isSidebarOpen,
  onQuickSearch,
}) => {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [searchVal, setSearchVal] = useState("");

  // Notifications are built from the stored feedback: recent complaints and results that need a human check.
  const today = toDay(new Date());
  const recentFlagged = feedbacks
    .filter((f) => statusOf(f, preferences) === "Flagged" && today - toDay(f.createdAt) <= 7)
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  const needsReview = feedbacks.filter((f) => statusOf(f, preferences) === "Needs Review");
  const notifications: Array<{ id: string; title: string; desc: string; time: string; type: "alert" | "info"; icon: typeof AlertTriangle; item?: FeedbackItem }> = [
    ...recentFlagged.slice(0, 4).map((f) => ({
      id: f.id,
      title: `Complaint: ${f.complaintCategory || f.topics[0] || "General"}`,
      desc: `${f.customerName}: "${f.feedbackText.slice(0, 90)}"`,
      time: f.createdAt,
      type: "alert" as const,
      icon: AlertTriangle,
      item: f,
    })),
    ...(needsReview.length
      ? [{ id: "review", title: `${needsReview.length} result${needsReview.length === 1 ? "" : "s"} need review`, desc: `Confidence below ${preferences.confidenceThreshold}%. Check them in the feedback table.`, time: "", type: "info" as const, icon: FileText }]
      : []),
  ];

  const llmName = llmLabel(engineStatus?.llm, false);
  const engineBadge = llmName && engineStatus?.llm.available
    ? { text: llmName, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" }
    : llmName && engineStatus?.llm.configured && engineStatus.localModel.state !== "error"
    ? { text: `${llmName} paused, using local model`, cls: "bg-amber-50 text-amber-700 border-amber-200" }
    : engineStatus?.localModel.state === "error"
    ? { text: "No engine available", cls: "bg-rose-50 text-rose-700 border-rose-200" }
    : { text: engineStatus?.localModel.state === "ready" ? "Local AI model" : "Local AI model (loading)", cls: "bg-slate-50 text-slate-700 border-slate-200" };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchVal.trim()) {
      onQuickSearch(searchVal.trim());
      onNavigate("feedback");
    }
  };

  return (
    <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between">
      {/* Left: Mobile hamburger & Brand */}
      <div className="flex items-center gap-3">
        <button
          id="mobile-sidebar-toggle"
          onClick={onToggleSidebar}
          className="lg:hidden p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl"
          aria-label="Toggle navigation menu"
        >
          {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>

        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-xs shadow-indigo-200">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-1.5">
              <span>AI Customer Feedback Analyzer</span>
              {engineStatus && (
                <span className={`hidden sm:inline-block px-1.5 py-0.5 rounded text-[9px] font-bold border ${engineBadge.cls}`}>{engineBadge.text}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Middle: Search input */}
      <div className="hidden md:flex items-center max-w-md w-full mx-6">
        <form onSubmit={handleSearchSubmit} className="relative w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchVal}
            onChange={(e) => setSearchVal(e.target.value)}
            placeholder="Search keywords, customer names, or topics..."
            className="w-full pl-9 pr-4 py-1.5 text-xs bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-900"
          />
        </form>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-2.5 sm:gap-3">
        {/* Landing Page link */}
        <button
          id="nav-to-landing-btn"
          onClick={onGoToLanding}
          className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          title="View Landing Page"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Landing Page
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            id="notifications-button"
            onClick={() => setShowNotifications(!showNotifications)}
            className="relative p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-600 ring-2 ring-white" />}
          </button>

          {showNotifications && (
            <div className="absolute right-0 mt-2 w-80 bg-white rounded-2xl shadow-xl border border-slate-200 p-4 z-50 animate-in fade-in duration-150">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-900">Notifications</span>
                <span className="text-[10px] font-semibold text-slate-400">Last 7 days</span>
              </div>
              <div className="mt-2 space-y-2.5">
                {notifications.length === 0 && <p className="text-xs text-slate-500 p-2.5">No new complaints in the last 7 days.</p>}
                {notifications.map((n) => {
                  const Icon = n.icon;
                  return (
                    <button
                      key={n.id}
                      onClick={() => {
                        setShowNotifications(false);
                        if (n.item) onSelectFeedback(n.item);
                        else onNavigate("feedback");
                      }}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-slate-50 transition-colors flex items-start gap-2.5"
                    >
                      <div className={`p-1.5 rounded-lg ${n.type === "alert" ? "bg-amber-50 text-amber-600" : "bg-indigo-50 text-indigo-600"} shrink-0 mt-0.5`}>
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-800 truncate">{n.title}</div>
                        <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{n.desc}</div>
                        {n.time && <div className="text-[9px] text-slate-400 mt-1">{n.time}</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* User Profile */}
        {user ? (
          <div className="relative">
            <button
              id="user-profile-menu-button"
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="flex items-center gap-2 p-1.5 pl-2.5 pr-2 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition-colors"
            >
              <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs font-bold">
                {user.name.charAt(0)}
              </div>
              <span className="text-xs font-bold text-slate-800 hidden sm:inline-block max-w-[100px] truncate">
                {user.name}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {showUserMenu && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-slate-200 p-2 z-50 animate-in fade-in duration-150">
                <div className="p-2.5 border-b border-slate-100">
                  <div className="text-xs font-bold text-slate-900">{user.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
                  <div className="text-[10px] text-indigo-600 font-semibold mt-1">{user.role}</div>
                </div>
                <div className="py-1">
                  <button
                    onClick={() => {
                      onNavigate("settings");
                      setShowUserMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 rounded-lg flex items-center gap-2 font-medium"
                  >
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    Account Settings
                  </button>
                  <button
                    id="header-logout-btn"
                    onClick={() => {
                      onLogout();
                      setShowUserMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-rose-600 hover:bg-rose-50 rounded-lg flex items-center gap-2 font-semibold transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5 text-rose-500" />
                    Logout
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <button
            onClick={onOpenAuth}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors"
          >
            Sign In
          </button>
        )}
      </div>
    </header>
  );
};
