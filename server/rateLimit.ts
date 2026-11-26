import type { Request, Response, NextFunction } from "express";

/** Fixed-window rate limiter kept in memory. `keyFn` decides who is counted (IP or user). */
export function rateLimit(opts: { windowMs: number; max: number; keyFn: (req: Request) => string; cost?: (req: Request) => number; message?: string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = opts.keyFn(req);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, entry);
    }
    entry.count += opts.cost ? Math.max(1, opts.cost(req)) : 1;
    if (entry.count > opts.max) {
      res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
      return res.status(429).json({ error: opts.message || "Too many requests. Please wait a moment and try again." });
    }
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    next();
  };
}
