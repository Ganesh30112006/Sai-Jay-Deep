import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from "react";
import { FeedbackItem, UserProfile, UserPreferences, DEFAULT_PREFERENCES, EngineStatus, InsightsResponse } from "./types";
import { Header } from "./components/Header";
import { Sidebar } from "./components/Sidebar";
import { LandingPage } from "./components/LandingPage";
import { AuthPage } from "./components/AuthPage";
import { FeedbackDetailModal } from "./components/FeedbackDetailModal";
import { ForcedPasswordChange } from "./components/ChangePasswordForm";
import { restoreSession, logout as apiLogout, updatePreferences, type SessionInfo } from "./services/auth";
import { feedbackApi, fetchAiInsights, fetchEngineStatus, setUnauthorizedHandler } from "./services/api";
import { CheckCircle2, X, RefreshCw } from "lucide-react";

// Dashboard views are loaded on demand so the landing and login pages stay small.
const OverviewView = lazy(() => import("./components/OverviewView").then((m) => ({ default: m.OverviewView })));
const AnalyzeFeedbackView = lazy(() => import("./components/AnalyzeFeedbackView").then((m) => ({ default: m.AnalyzeFeedbackView })));
const FeedbackTableView = lazy(() => import("./components/FeedbackTableView").then((m) => ({ default: m.FeedbackTableView })));
const AnalyticsView = lazy(() => import("./components/AnalyticsView").then((m) => ({ default: m.AnalyticsView })));
const AiInsightsView = lazy(() => import("./components/AiInsightsView").then((m) => ({ default: m.AiInsightsView })));
const ReportsView = lazy(() => import("./components/ReportsView").then((m) => ({ default: m.ReportsView })));
const SettingsView = lazy(() => import("./components/SettingsView").then((m) => ({ default: m.SettingsView })));
// The admin console has its own URL (/admin) and is not linked from the app.
const AdminApp = lazy(() => import("./components/AdminApp"));

const VIEWS = ["overview", "analyze", "feedback", "analytics", "insights", "reports", "settings"];

const isAdminPath = () => window.location.pathname.replace(/\/+$/, "").toLowerCase() === "/admin";

export default function App() {
  if (isAdminPath()) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-slate-950" />}>
        <AdminApp />
      </Suspense>
    );
  }
  return <MainApp />;
}

function MainApp() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const isAuthenticated = !!user;

  const [currentScreen, setCurrentScreen] = useState<"landing" | "auth" | "app">("landing");
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authNotice, setAuthNotice] = useState<{ type: "success" | "warning" | "error"; message: string } | null>(null);
  const [activeView, setActiveView] = useState<string>("overview");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [loginSuccessToast, setLoginSuccessToast] = useState<string | null>(null);

  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [insights, setInsights] = useState<InsightsResponse | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [selectedFeedbackForModal, setSelectedFeedbackForModal] = useState<FeedbackItem | null>(null);
  const [tableSearchQuery, setTableSearchQuery] = useState({ q: "", n: 0 });

  const navigate = useCallback((view: string) => {
    setActiveView(view);
    window.history.pushState({ screen: view }, "", `#${view}`);
  }, []);

  const resetToLogin = useCallback((message = "Please log in to continue.") => {
    setUser(null);
    setFeedbacks([]);
    setInsights(null);
    setAuthNotice({ type: "warning", message });
    setAuthMode("login");
    setCurrentScreen("auth");
    window.history.replaceState({ screen: "login" }, "", "#login");
  }, []);

  // Server says the token is no longer valid -> back to login.
  useEffect(() => setUnauthorizedHandler((message) => resetToLogin(message)), [resetToLogin]);

  // Engine status (Gemini configured? local model loaded?). Poll while the model is still loading.
  useEffect(() => {
    let timer: number | undefined;
    const poll = () =>
      fetchEngineStatus()
        .then((s) => {
          setEngineStatus(s);
          if (s.localModel.state === "loading" || s.localModel.state === "idle") timer = window.setTimeout(poll, 5000);
        })
        .catch(() => (timer = window.setTimeout(poll, 10000)));
    poll();
    return () => window.clearTimeout(timer);
  }, []);

  const loadFeedback = useCallback(async () => {
    try {
      setFeedbackError(null);
      setFeedbacks(await feedbackApi.list());
    } catch (e: any) {
      setFeedbackError(e.message);
    }
  }, []);

  const startSession = useCallback(
    (s: Pick<SessionInfo, "user" | "preferences">) => {
      setUser(s.user);
      setPreferences(s.preferences || DEFAULT_PREFERENCES);
      // After an admin reset, the server allows nothing until a new password is chosen.
      if (!s.user.mustChangePassword) loadFeedback();
    },
    [loadFeedback]
  );

  // On first load: validate any stored token with the server, then route by URL hash.
  useEffect(() => {
    (async () => {
      const session = await restoreSession();
      const hash = window.location.hash.toLowerCase().replace("#", "");
      const view = hash === "dashboard" ? "overview" : hash;
      if (session) {
        startSession(session);
        if (VIEWS.includes(view)) {
          setCurrentScreen("app");
          setActiveView(view);
        }
      } else if (hash === "login" || hash === "signup") {
        setCurrentScreen("auth");
        setAuthMode(hash);
      } else if (VIEWS.includes(view)) {
        resetToLogin();
      }
      setBooting(false);
    })();
  }, [startSession, resetToLogin]);

  // Back/forward buttons: keep protected pages behind login.
  useEffect(() => {
    const onPop = () => {
      const hash = window.location.hash.replace("#", "");
      if (VIEWS.includes(hash)) {
        if (!user) resetToLogin();
        else {
          setCurrentScreen("app");
          setActiveView(hash);
        }
      } else if (hash === "login" || hash === "signup") {
        setCurrentScreen("auth");
        setAuthMode(hash);
      } else setCurrentScreen("landing");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [user, resetToLogin]);

  // Insights are computed on the server from the stored feedback. Refresh when the data changes.
  const refreshInsights = useCallback(async () => {
    setInsightsLoading(true);
    try {
      setInsights(await fetchAiInsights());
    } catch (e: any) {
      setInsights((prev) => prev ?? { insights: [], source: "rules", basedOn: -1 });
      setFeedbackError(e.message);
    } finally {
      setInsightsLoading(false);
    }
  }, []);

  const lastInsightsAttempt = useRef<number | null>(null);
  useEffect(() => {
    if (!user || currentScreen !== "app" || user.mustChangePassword) return;
    if (!["overview", "insights", "reports"].includes(activeView)) return;
    if (insightsLoading) return;
    if (insights && insights.basedOn === feedbacks.length) return;
    if (lastInsightsAttempt.current === feedbacks.length && insights) return; // don't retry a failed request in a loop
    lastInsightsAttempt.current = feedbacks.length;
    refreshInsights();
  }, [user, currentScreen, activeView, feedbacks.length, insights, insightsLoading, refreshInsights]);

  const requireAuth = () => {
    if (!user) {
      resetToLogin();
      return false;
    }
    return true;
  };

  const handleOpenAuth = (mode: "login" | "signup" = "login") => {
    setAuthMode(mode);
    setAuthNotice(null);
    setCurrentScreen("auth");
    window.history.pushState({ screen: mode }, "", `#${mode}`);
  };

  const handleLoginSuccess = (session: SessionInfo) => {
    startSession(session);
    setAuthNotice(null);
    setCurrentScreen("app");
    setActiveView("overview");
    setLoginSuccessToast("Login successful. Welcome back!");
    window.history.pushState({ screen: "overview" }, "", "#overview");
    setTimeout(() => setLoginSuccessToast(null), 6000);
  };

  const handleLogout = async () => {
    await apiLogout();
    setLoginSuccessToast(null);
    resetToLogin();
  };

  const handleEnterDashboard = () => {
    if (requireAuth()) {
      setCurrentScreen("app");
      navigate("overview");
    }
  };

  const handleQuickAnalyze = () => {
    if (requireAuth()) {
      setCurrentScreen("app");
      navigate("analyze");
    }
  };

  // Saving goes through the server so data survives a refresh.
  const handleAddFeedbacks = async (items: FeedbackItem[]) => {
    const saved = await feedbackApi.save(items);
    setFeedbacks((prev) => [...saved, ...prev]);
    return saved;
  };

  const handleLoadSample = async () => {
    try {
      const sample = await feedbackApi.loadSample();
      setFeedbacks((prev) => [...sample, ...prev]);
    } catch (e: any) {
      setFeedbackError(e.message);
    }
  };

  const handleDeleteFeedback = async (id: string) => {
    await feedbackApi.remove(id);
    setFeedbacks((prev) => prev.filter((f) => f.id !== id));
    setSelectedFeedbackForModal(null);
  };

  const handleClearAll = async () => {
    await feedbackApi.clear();
    setFeedbacks([]);
  };

  const handleUpdatePreferences = async (prefs: UserPreferences) => {
    const r = await updatePreferences(prefs);
    setPreferences(r.preferences);
    setInsights(null); // thresholds affect the rule-based insights
  };

  const searchFor = (q: string) => {
    setTableSearchQuery((s) => ({ q, n: s.n + 1 }));
    navigate("feedback");
  };

  const renderActiveDashboardView = () => {
    if (!user) return null;
    switch (activeView) {
      case "analyze":
        return (
          <AnalyzeFeedbackView
            engineStatus={engineStatus}
            onSaveFeedbacks={handleAddFeedbacks}
            onNavigateToFeedbackTable={() => navigate("feedback")}
          />
        );
      case "feedback":
        return (
          <FeedbackTableView
            feedbacks={feedbacks}
            preferences={preferences}
            onSelectFeedback={setSelectedFeedbackForModal}
            searchQuery={tableSearchQuery}
          />
        );
      case "analytics":
        return <AnalyticsView feedbacks={feedbacks} onFilterByKeyword={searchFor} onFilterByTopic={searchFor} />;
      case "insights":
        return <AiInsightsView feedbacks={feedbacks} insights={insights} isLoading={insightsLoading} onRefresh={refreshInsights} />;
      case "reports":
        return <ReportsView feedbacks={feedbacks} insights={insights} preferences={preferences} />;
      case "settings":
        return (
          <SettingsView
            user={user}
            preferences={preferences}
            engineStatus={engineStatus}
            feedbackCount={feedbacks.length}
            onUpdateUser={setUser}
            onUpdatePreferences={handleUpdatePreferences}
            onClearData={handleClearAll}
            onLogout={handleLogout}
          />
        );
      default:
        return (
          <OverviewView
            feedbacks={feedbacks}
            insights={insights}
            onSelectFeedback={setSelectedFeedbackForModal}
            onNavigate={navigate}
            onLoadSample={handleLoadSample}
          />
        );
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm gap-2">
        <RefreshCw className="w-4 h-4 animate-spin" /> Loading...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased selection:bg-indigo-500 selection:text-white">
      {currentScreen === "landing" ? (
        <LandingPage isAuthenticated={isAuthenticated} onOpenAuth={handleOpenAuth} onEnterDashboard={handleEnterDashboard} onQuickAnalyze={handleQuickAnalyze} />
      ) : currentScreen === "auth" ? (
        <AuthPage
          initialMode={authMode}
          initialNotice={authNotice}
          demo={engineStatus?.demo}
          onLoginSuccess={handleLoginSuccess}
          onGoToLanding={() => {
            setCurrentScreen("landing");
            setAuthNotice(null);
            window.history.pushState({ screen: "landing" }, "", "/");
          }}
        />
      ) : (
        <div className="min-h-screen flex flex-col">
          <Header
            user={user}
            feedbacks={feedbacks}
            preferences={preferences}
            engineStatus={engineStatus}
            onNavigate={navigate}
            onOpenAuth={() => handleOpenAuth("login")}
            onLogout={handleLogout}
            onGoToLanding={() => {
              setCurrentScreen("landing");
              window.history.pushState({ screen: "landing" }, "", "/");
            }}
            onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
            isSidebarOpen={isSidebarOpen}
            onQuickSearch={searchFor}
            onSelectFeedback={setSelectedFeedbackForModal}
          />

          <div className="flex-1 flex">
            <Sidebar
              activeView={activeView}
              onNavigate={(view) => {
                navigate(view);
                setIsSidebarOpen(false);
              }}
              isOpen={isSidebarOpen}
              onClose={() => setIsSidebarOpen(false)}
              feedbackCount={feedbacks.length}
              insightsCount={insights?.insights.length ?? 0}
              onLogout={handleLogout}
            />

            <main className="flex-1 lg:pl-64 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
              {loginSuccessToast && (
                <div
                  id="login-success-toast"
                  className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 text-xs font-semibold flex items-center justify-between shadow-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 rounded-lg bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </div>
                    <span className="font-bold">{loginSuccessToast}</span>
                  </div>
                  <button onClick={() => setLoginSuccessToast(null)} className="p-1 text-emerald-700 hover:text-emerald-900 rounded-md" aria-label="Dismiss message">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {feedbackError && (
                <div className="mb-6 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between">
                  <span>{feedbackError}</span>
                  <button onClick={() => setFeedbackError(null)} aria-label="Dismiss error">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <Suspense
                fallback={
                  <div className="p-12 text-center text-slate-400 text-sm flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" /> Loading...
                  </div>
                }
              >
                {renderActiveDashboardView()}
              </Suspense>
            </main>
          </div>
        </div>
      )}

      {user?.mustChangePassword && currentScreen === "app" && (
        <ForcedPasswordChange
          user={user}
          onChanged={(u) => {
            setUser(u);
            loadFeedback();
          }}
          onLogout={handleLogout}
        />
      )}

      <FeedbackDetailModal
        feedback={selectedFeedbackForModal}
        allFeedbacks={feedbacks}
        preferences={preferences}
        onClose={() => setSelectedFeedbackForModal(null)}
        onSelectFeedback={setSelectedFeedbackForModal}
        onDelete={handleDeleteFeedback}
      />
    </div>
  );
}
