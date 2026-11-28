import express, { type Request, type Response, type NextFunction } from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import helmet from "helmet";
import compression from "compression";
import { config, DEMO_USER, llmModelName } from "./server/config";
import { log, errInfo } from "./server/logger";
import { llmAvailable, llmConfigured, llmState } from "./server/nlp/llm";
import { authRouter, requireAuth, requireAdmin, requirePasswordCurrent, ensureDemoUser, bootstrapAdmin, type AuthedRequest } from "./server/auth";
import { adminRouter } from "./server/admin";
import { feedbackStore } from "./server/store";
import { rateLimit } from "./server/rateLimit";
import { analyzeTexts, engineStats } from "./server/nlp/analyze";
import { loadLocalModel, localModelState } from "./server/nlp/localModel";
import { generateInsights } from "./server/insights";
import { SAMPLE_FEEDBACK } from "./src/data/demoData";
import { todayISO, toDay } from "./src/lib/stats";
import { sanitizeTopics } from "./src/lib/taxonomy";
import type { FeedbackItem, EngineStatus, AnalysisResponse } from "./src/types";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // one proxy hop (load balancer / App Runner) in front of the app

// Security headers. The CSP is only enforced in production because the Vite dev server injects inline scripts.
app.use(
  helmet({
    contentSecurityPolicy: config.isProduction
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            imgSrc: ["'self'", "data:"],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            upgradeInsecureRequests: null,
          },
        }
      : false,
    hsts: config.isProduction ? { maxAge: 15_552_000, includeSubDomains: true } : false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(compression());

// Request id + access log (method, path, status, duration). Bodies are never logged.
app.use((req, res, next) => {
  const hdr = req.headers["x-request-id"];
  const id = (typeof hdr === "string" && /^[\w-]{1,64}$/.test(hdr) && hdr) || crypto.randomUUID();
  res.setHeader("X-Request-Id", id);
  (req as any).id = id;
  if (!req.path.startsWith("/api/")) return next();
  const start = process.hrtime.bigint();
  const reqPath = req.path; // read now: mounted routers rewrite req.path later
  res.on("finish", () => {
    if (reqPath === "/api/health") return;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    log.info("http", { id, method: req.method, path: reqPath, status: res.statusCode, ms: Math.round(ms), user: (req as AuthedRequest).user?.id });
  });
  next();
});

app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "2mb" }));

const userKey = (req: Request) => `user:${(req as AuthedRequest).user?.id || req.ip}`;
const analyzeLimiter = rateLimit({
  windowMs: 60_000,
  max: 600, // texts per minute per user
  keyFn: userKey,
  cost: (req) => (Array.isArray(req.body?.items) ? req.body.items.length : 1),
  message: "Analysis limit reached (600 texts per minute). Please wait a minute.",
});

const asyncRoute = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  fn(req, res).catch(next);

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, max) : "";
}

// ---------- Public routes ----------
function engineStatus(): EngineStatus {
  return {
    llm: {
      provider: config.llmProvider,
      configured: llmConfigured(),
      available: llmAvailable(),
      model: llmModelName(),
      ...(config.llmProvider === "bedrock" ? { region: config.awsRegion } : {}),
    },
    localModel: { name: config.localModelName, ...localModelState },
    demoAccount: config.demoAccount,
    ...(config.demoAccount ? { demo: { email: DEMO_USER.email, password: DEMO_USER.password, admin: !config.isProduction } } : {}),
  };
}

// Liveness: the process is up. Also read by the UI before login (engine names, demo login).
app.get("/api/health", (_req, res) => res.json({ status: "ok", ...engineStatus() }));

// Readiness: storage is writable and at least one analysis engine can run.
app.get(
  "/api/ready",
  asyncRoute(async (_req, res) => {
    const checks: Record<string, boolean> = {};
    try {
      await fs.promises.access(config.dataDir, fs.constants.W_OK);
      checks.storage = true;
    } catch {
      checks.storage = false;
    }
    checks.engine = llmAvailable() || localModelState.state === "ready";
    const ok = Object.values(checks).every(Boolean);
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "not ready", checks });
  })
);

app.use("/api/auth", authRouter);

// ---------- Protected routes ----------
const isPublic = (p: string) => p === "/health" || p === "/ready" || p.startsWith("/auth/");
app.use("/api", (req, res, next) => (isPublic(req.path) ? next() : requireAuth(req, res, next)));
// After an admin password reset, nothing but /api/auth/* works until the user picks a new password.
app.use("/api", (req, res, next) => (isPublic(req.path) ? next() : requirePasswordCurrent(req, res, next)));
// Admin console API. The page lives at /admin; these checks are what actually protect it.
app.use("/api/admin", requireAdmin, adminRouter);

// Engine details and usage counters for signed-in users (Settings page).
app.get("/api/engine", (_req, res) => {
  res.json({
    ...engineStatus(),
    usage: { ...engineStats, llmCalls: llmState.calls, llmErrors: llmState.errors },
    ...(llmState.lastError ? { lastError: llmState.lastError } : {}),
  });
});

app.post(
  "/api/analyze-single",
  analyzeLimiter,
  asyncRoute(async (req, res) => {
    const text = cleanText(req.body?.feedbackText, config.maxTextLength);
    if (!text) return res.status(400).json({ error: "Please enter some feedback text." });
    const [result] = await analyzeTexts([text]);
    res.json(result);
  })
);

app.post(
  "/api/analyze-batch",
  analyzeLimiter,
  asyncRoute(async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items || items.length === 0) return res.status(400).json({ error: "No feedback rows were sent." });
    if (items.length > config.maxBatchItems) return res.status(413).json({ error: `Please upload at most ${config.maxBatchItems} rows at a time.` });
    const rows = items
      .map((it: any) => ({
        text: cleanText(it?.feedbackText, config.maxTextLength),
        customerName: cleanText(it?.customerName, 120) || "Customer",
        createdAt: typeof it?.createdAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(it.createdAt) ? it.createdAt : todayISO(),
        rating: Number.isInteger(it?.rating) && it.rating >= 1 && it.rating <= 5 ? it.rating : undefined,
      }))
      .filter((r: any) => r.text);
    const analyses = await analyzeTexts(rows.map((r: any) => r.text));
    const results = rows.map((r: any, i: number) => toFeedbackItem(analyses[i], r));
    const sources = results.reduce((acc: Record<string, number>, f: FeedbackItem) => ((acc[f.source!] = (acc[f.source!] || 0) + 1), acc), {});
    res.json({ results, total: results.length, sources });
  })
);

function toFeedbackItem(a: AnalysisResponse, r: { text: string; customerName: string; createdAt: string; rating?: number }): FeedbackItem {
  return {
    id: `fb-${crypto.randomUUID()}`,
    customerName: r.customerName,
    feedbackText: r.text,
    sentiment: a.sentiment,
    confidence: a.confidence,
    topics: a.topics,
    keywords: a.keywords,
    summary: a.summary,
    complaintDetected: a.complaintDetected,
    complaintCategory: a.complaintCategory,
    actionRecommendation: a.actionRecommendation,
    createdAt: r.createdAt,
    status: a.complaintDetected ? "Flagged" : "Analyzed",
    rating: r.rating,
    source: a.source,
    modelName: a.modelName,
  };
}

/** Validates an item coming from the browser before it is stored. */
function sanitizeItem(raw: any): FeedbackItem | null {
  const text = cleanText(raw?.feedbackText, config.maxTextLength);
  if (!text || !["Positive", "Negative", "Neutral"].includes(raw?.sentiment)) return null;
  const conf = Number(raw?.confidence);
  return {
    id: `fb-${crypto.randomUUID()}`,
    customerName: cleanText(raw?.customerName, 120) || "Customer",
    customerEmail: cleanText(raw?.customerEmail, 200) || undefined,
    feedbackText: text,
    sentiment: raw.sentiment,
    confidence: Number.isFinite(conf) ? Math.min(100, Math.max(0, Math.round(conf))) : 0,
    topics: sanitizeTopics(raw?.topics),
    keywords: Array.isArray(raw?.keywords) ? raw.keywords.filter((k: unknown) => typeof k === "string").slice(0, 8).map((k: string) => k.slice(0, 40)) : [],
    summary: cleanText(raw?.summary, 500),
    complaintDetected: !!raw?.complaintDetected,
    complaintCategory: raw?.complaintCategory ? cleanText(raw.complaintCategory, 60) : null,
    actionRecommendation: cleanText(raw?.actionRecommendation, 400),
    createdAt: typeof raw?.createdAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.createdAt) ? raw.createdAt : todayISO(),
    status: raw?.complaintDetected ? "Flagged" : "Analyzed",
    rating: Number.isInteger(raw?.rating) && raw.rating >= 1 && raw.rating <= 5 ? raw.rating : undefined,
    source: ["bedrock", "gemini", "local-model", "sample-data"].includes(raw?.source) ? raw.source : undefined,
    modelName: cleanText(raw?.modelName, 120) || undefined,
  };
}

app.get(
  "/api/feedback",
  asyncRoute(async (req, res) => {
    res.json({ items: await feedbackStore.list((req as AuthedRequest).user.id) });
  })
);

app.post(
  "/api/feedback",
  asyncRoute(async (req, res) => {
    const incoming = Array.isArray(req.body?.items) ? req.body.items : [];
    if (incoming.length === 0 || incoming.length > config.maxBatchItems) return res.status(400).json({ error: `Send between 1 and ${config.maxBatchItems} items.` });
    const clean = incoming.map(sanitizeItem).filter(Boolean) as FeedbackItem[];
    if (clean.length === 0) return res.status(400).json({ error: "None of the items were valid." });
    await feedbackStore.update((req as AuthedRequest).user.id, (items) => [...clean, ...items]);
    res.status(201).json({ items: clean });
  })
);

app.post(
  "/api/feedback/sample",
  asyncRoute(async (req, res) => {
    // Shift sample dates so the newest sample review is dated today.
    const newest = Math.max(...SAMPLE_FEEDBACK.map((f) => toDay(f.createdAt)));
    const shift = toDay(new Date()) - newest;
    const sample: FeedbackItem[] = SAMPLE_FEEDBACK.map((f) => ({
      ...f,
      id: `fb-${crypto.randomUUID()}`,
      createdAt: new Date((toDay(f.createdAt) + shift) * 86_400_000).toISOString().slice(0, 10),
      source: "sample-data",
      modelName: "hand-labelled sample",
    }));
    await feedbackStore.update((req as AuthedRequest).user.id, (items) => [...sample, ...items]);
    res.status(201).json({ items: sample });
  })
);

app.delete(
  "/api/feedback/:id",
  asyncRoute(async (req, res) => {
    let found = false;
    await feedbackStore.update((req as AuthedRequest).user.id, (items) => {
      const next = items.filter((f) => f.id !== req.params.id);
      found = next.length !== items.length;
      return next;
    });
    if (!found) return res.status(404).json({ error: "Feedback item not found." });
    res.json({ ok: true });
  })
);

app.delete(
  "/api/feedback",
  asyncRoute(async (req, res) => {
    await feedbackStore.update((req as AuthedRequest).user.id, () => []);
    res.json({ ok: true });
  })
);

app.post(
  "/api/generate-insights",
  asyncRoute(async (req, res) => {
    const user = (req as AuthedRequest).user;
    const items = await feedbackStore.list(user.id);
    res.json(await generateInsights(items, user.preferences.confidenceThreshold));
  })
);

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

// Error handler: log details on the server, return a generic message to the client.
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "The request is too large. Please upload fewer rows." });
  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "The request body is not valid JSON." });
  log.error("http.unhandled", { id: (req as any).id, path: req.path, ...errInfo(err), stack: config.isProduction ? undefined : err?.stack });
  const modelDown = localModelState.state === "error";
  res.status(modelDown ? 503 : 500).json({
    error: modelDown
      ? "No analysis engine is available: the cloud model is not reachable and the local model could not be loaded. Check the server log."
      : "Something went wrong on the server. Please try again.",
  });
});

// ---------- Front end ----------
async function startServer() {
  // Fail fast if the data folder cannot be written.
  await fs.promises.mkdir(config.dataDir, { recursive: true });
  await fs.promises.access(config.dataDir, fs.constants.W_OK);
  await ensureDemoUser();
  await bootstrapAdmin();

  if (config.isProduction && config.demoAccount) log.warn("startup.demo_account_enabled", { hint: "Set DEMO_ACCOUNT=false for a public deployment." });
  if (!llmConfigured()) log.warn("startup.no_llm", { hint: "Set AWS_REGION (Bedrock) or GEMINI_API_KEY. Using the local model only." });

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    // Hashed build files never change, so they can be cached for a year; index.html must always be revalidated.
    app.use("/assets", express.static(path.join(distPath, "assets"), { immutable: true, maxAge: "1y", index: false }));
    app.use(express.static(distPath, { index: false, maxAge: 0 }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(config.port, "0.0.0.0", () => {
    log.info("startup.listening", {
      url: `http://localhost:${config.port}`,
      env: config.isProduction ? "production" : "development",
      llm: config.llmProvider,
      model: llmModelName(),
      ...(config.llmProvider === "bedrock" ? { region: config.awsRegion } : {}),
      localModel: config.localModelName,
      dataDir: config.dataDir,
    });
  });
  // Keep idle connections open longer than a load balancer's idle timeout (60 s on ALB) to avoid 502s.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 5 * 60_000; // a 500-row batch can take a few minutes

  // Load the local model in the background so the first analysis is fast.
  loadLocalModel().then(
    () => log.info("local_model.ready", { model: config.localModelName }),
    (err) => log.error("local_model.failed", { model: config.localModelName, ...errInfo(err) })
  );

  // Graceful shutdown: stop taking new connections and let running requests finish (max 25 s).
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    log.info("shutdown.start", { signal });
    server.close(() => {
      log.info("shutdown.done");
      process.exit(0);
    });
    server.closeIdleConnections?.();
    setTimeout(() => {
      log.warn("shutdown.forced");
      process.exit(1);
    }, 25_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

process.on("unhandledRejection", (err) => log.error("process.unhandled_rejection", errInfo(err)));
process.on("uncaughtException", (err) => {
  log.error("process.uncaught_exception", { ...errInfo(err), stack: err?.stack });
  process.exit(1);
});

startServer().catch((err) => {
  log.error("startup.failed", { ...errInfo(err), stack: err?.stack });
  process.exit(1);
});
