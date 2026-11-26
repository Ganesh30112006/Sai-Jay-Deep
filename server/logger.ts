// Small structured logger. Production: one JSON object per line (works with CloudWatch Logs Insights).
// Development: readable text. Never log feedback text, passwords or tokens.
import { config } from "./config";

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof LEVELS;
const min = LEVELS[(config.logLevel as Level) in LEVELS ? (config.logLevel as Level) : "info"];

function write(level: Level, msg: string, fields?: Record<string, unknown>) {
  if (LEVELS[level] < min) return;
  const stream = level === "error" || level === "warn" ? process.stderr : process.stdout;
  if (config.isProduction) {
    stream.write(JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }) + "\n");
  } else {
    const extra = fields && Object.keys(fields).length ? " " + JSON.stringify(fields) : "";
    stream.write(`[${level}] ${msg}${extra}\n`);
  }
}

export const log = {
  debug: (msg: string, f?: Record<string, unknown>) => write("debug", msg, f),
  info: (msg: string, f?: Record<string, unknown>) => write("info", msg, f),
  warn: (msg: string, f?: Record<string, unknown>) => write("warn", msg, f),
  error: (msg: string, f?: Record<string, unknown>) => write("error", msg, f),
};

export const errInfo = (err: any) => ({ error: `${err?.name || "Error"}: ${String(err?.message || err)}`.slice(0, 500) });
