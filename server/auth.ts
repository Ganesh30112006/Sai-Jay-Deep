// Server-side accounts and sessions. Passwords are hashed with scrypt; session tokens are random
// 32-byte values and only their SHA-256 hash is stored, so the data folder never holds a usable token.
import crypto from "crypto";
import { promisify } from "util";
import express, { type Request, type Response, type NextFunction } from "express";
import { config, DEMO_USER } from "./config";
import { usersStore, sessionsStore, type StoredUser } from "./store";
import { rateLimit } from "./rateLimit";
import { DEFAULT_PREFERENCES, type UserProfile, type UserPreferences } from "../src/types";

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function hashPassword(password: string, saltHex?: string) {
  const salt = saltHex ? Buffer.from(saltHex, "hex") : crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return { hash: hash.toString("hex"), salt: salt.toString("hex") };
}

export async function verifyPassword(password: string, user: Pick<StoredUser, "passwordHash" | "salt">) {
  const { hash } = await hashPassword(password, user.salt);
  const a = Buffer.from(hash, "hex"), b = Buffer.from(user.passwordHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const tokenHash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export function publicProfile(u: StoredUser): UserProfile {
  return { name: u.name, email: u.email, role: u.role, company: u.company };
}

function cleanText(v: unknown, max = 120): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function createUser(input: { name: string; email: string; password: string; role?: string; company?: string }): Promise<StoredUser> {
  const email = input.email.trim().toLowerCase();
  const { hash, salt } = await hashPassword(input.password);
  const user: StoredUser = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    email,
    role: input.role?.trim() || "Customer Experience Lead",
    company: input.company?.trim() || "",
    passwordHash: hash,
    salt,
    createdAt: new Date().toISOString(),
    preferences: { ...DEFAULT_PREFERENCES },
  };
  let exists = false;
  await usersStore.update((users) => {
    if (users.some((u) => u.email === email)) {
      exists = true;
      return users;
    }
    return [...users, user];
  });
  if (exists) throw Object.assign(new Error("An account with this email already exists. Please log in."), { status: 409 });
  return user;
}

export async function ensureDemoUser() {
  if (!config.demoAccount) return;
  const users = await usersStore.all();
  if (users.some((u) => u.email === DEMO_USER.email)) return;
  await createUser(DEMO_USER).catch(() => undefined);
}

async function createSession(userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  await sessionsStore.update((s) => {
    for (const [k, v] of Object.entries(s)) if (v.expiresAt < now) delete s[k]; // prune expired
    s[tokenHash(token)] = { userId, expiresAt: now + config.sessionDays * 86_400_000 };
    return s;
  });
  return token;
}

export interface AuthedRequest extends Request {
  user: StoredUser;
  tokenHash: string;
}

/** Rejects the request with 401 unless it carries a valid, unexpired session token. */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) return res.status(401).json({ error: "Please log in to continue." });
    const th = tokenHash(token);
    const session = (await sessionsStore.all())[th];
    if (!session || session.expiresAt < Date.now()) return res.status(401).json({ error: "Your session has expired. Please log in again." });
    const user = (await usersStore.all()).find((u) => u.id === session.userId);
    if (!user) return res.status(401).json({ error: "Please log in to continue." });
    (req as AuthedRequest).user = user;
    (req as AuthedRequest).tokenHash = th;
    next();
  } catch (err) {
    next(err);
  }
}

export const authRouter = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, max: 20, keyFn: (req) => `login:${req.ip}`, message: "Too many login attempts. Please wait 15 minutes." });

authRouter.post("/register", loginLimiter, async (req, res, next) => {
  try {
    const name = cleanText(req.body?.name);
    const email = cleanText(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!name) return res.status(400).json({ error: "Please enter your full name." });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Please enter a valid email address." });
    if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters long." });
    if (password.length > 200) return res.status(400).json({ error: "Password is too long." });
    await createUser({ name, email, password, role: cleanText(req.body?.role), company: cleanText(req.body?.company) });
    res.status(201).json({ ok: true });
  } catch (err: any) {
    if (err.status === 409) return res.status(409).json({ error: err.message });
    next(err);
  }
});

authRouter.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const email = cleanText(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const user = (await usersStore.all()).find((u) => u.email === email);
    // Same message and similar work for unknown email and wrong password.
    const ok = user ? await verifyPassword(password, user) : (await hashPassword(password), false);
    if (!user || !ok) return res.status(401).json({ error: "Invalid email or password. Please try again." });
    const token = await createSession(user.id);
    res.json({ token, user: publicProfile(user), preferences: user.preferences });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", requireAuth, async (req, res, next) => {
  try {
    const th = (req as AuthedRequest).tokenHash;
    await sessionsStore.update((s) => {
      delete s[th];
      return s;
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/me", requireAuth, (req, res) => {
  const u = (req as AuthedRequest).user;
  res.json({ user: publicProfile(u), preferences: u.preferences });
});

authRouter.patch("/profile", requireAuth, async (req, res, next) => {
  try {
    const me = (req as AuthedRequest).user;
    const name = cleanText(req.body?.name) || me.name;
    const email = (cleanText(req.body?.email, 200) || me.email).toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Please enter a valid email address." });
    let conflict = false;
    let updated: StoredUser | undefined;
    await usersStore.update((users) => {
      if (users.some((u) => u.email === email && u.id !== me.id)) {
        conflict = true;
        return users;
      }
      return users.map((u) => {
        if (u.id !== me.id) return u;
        updated = { ...u, name, email, role: cleanText(req.body?.role) || u.role, company: cleanText(req.body?.company) };
        return updated;
      });
    });
    if (conflict) return res.status(409).json({ error: "Another account already uses this email." });
    res.json({ user: publicProfile(updated!) });
  } catch (err) {
    next(err);
  }
});

authRouter.patch("/preferences", requireAuth, async (req, res, next) => {
  try {
    const me = (req as AuthedRequest).user;
    const t = Number(req.body?.confidenceThreshold);
    const prefs: UserPreferences = {
      confidenceThreshold: Number.isFinite(t) ? Math.min(99, Math.max(0, Math.round(t))) : me.preferences.confidenceThreshold,
      autoFlagComplaints: typeof req.body?.autoFlagComplaints === "boolean" ? req.body.autoFlagComplaints : me.preferences.autoFlagComplaints,
    };
    await usersStore.update((users) => users.map((u) => (u.id === me.id ? { ...u, preferences: prefs } : u)));
    res.json({ preferences: prefs });
  } catch (err) {
    next(err);
  }
});
