// Server-side accounts and sessions. Passwords are hashed with scrypt; session tokens are random
// 32-byte values and only their SHA-256 hash is stored, so the data folder never holds a usable token.
// Access roles (admin / user) are checked here on every request, never trusted from the browser.
import crypto from "crypto";
import { promisify } from "util";
import express, { type Request, type Response, type NextFunction } from "express";
import { config, DEMO_USER } from "./config";
import { usersStore, sessionsStore, accessRoleOf, activeAdmins, type StoredUser } from "./store";
import { rateLimit } from "./rateLimit";
import { audit } from "./audit";
import { log } from "./logger";
import { DEFAULT_PREFERENCES, type AccessRole, type UserProfile, type UserPreferences } from "../src/types";

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;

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

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters long.`;
  if (pw.length > MAX_PASSWORD) return "Password is too long.";
  return null;
}

/** Readable one-time password for admin resets, e.g. "Kp7m-Qx2r-Wd9t". */
export function temporaryPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(12);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export function publicProfile(u: StoredUser): UserProfile {
  return {
    name: u.name,
    email: u.email,
    role: u.role,
    company: u.company,
    accessRole: accessRoleOf(u),
    ...(u.mustChangePassword ? { mustChangePassword: true } : {}),
  };
}

function cleanText(v: unknown, max = 120): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
  role?: string;
  company?: string;
  accessRole?: AccessRole;
  mustChangePassword?: boolean;
}): Promise<StoredUser> {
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
    accessRole: input.accessRole || "user",
    ...(input.mustChangePassword ? { mustChangePassword: true } : {}),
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

/** Demo login: an admin in development (to show the admin page), a normal user in production. */
export async function ensureDemoUser() {
  if (!config.demoAccount) return;
  const role: AccessRole = config.isProduction ? "user" : "admin";
  const users = await usersStore.all();
  if (!users.some((u) => u.email === DEMO_USER.email)) {
    await createUser({ ...DEMO_USER, accessRole: role }).catch(() => undefined);
    return;
  }
  await usersStore.update((all) => all.map((u) => (u.email === DEMO_USER.email ? { ...u, accessRole: role, disabled: false } : u)));
}

/**
 * First administrator from ADMIN_EMAIL / ADMIN_PASSWORD. An existing account is promoted only when the
 * password matches, so registering with someone else's email first cannot win admin rights.
 */
export async function bootstrapAdmin() {
  const { adminEmail, adminPassword } = config;
  if (adminEmail && adminPassword) {
    if (!EMAIL_RE.test(adminEmail) || passwordProblem(adminPassword)) {
      log.error("admin.bootstrap_invalid", { hint: `ADMIN_EMAIL must be valid and ADMIN_PASSWORD at least ${MIN_PASSWORD} characters.` });
    } else {
      const existing = (await usersStore.all()).find((u) => u.email === adminEmail);
      if (!existing) {
        const u = await createUser({ name: "Administrator", email: adminEmail, password: adminPassword, accessRole: "admin", mustChangePassword: true });
        await audit("system.admin_bootstrap", { target: u, detail: "Created from ADMIN_EMAIL; password change required at first login" });
      } else if (accessRoleOf(existing) !== "admin" || existing.disabled) {
        if (await verifyPassword(adminPassword, existing)) {
          await usersStore.update((all) => all.map((u) => (u.id === existing.id ? { ...u, accessRole: "admin", disabled: false } : u)));
          await audit("system.admin_bootstrap", { target: existing, detail: "Promoted from ADMIN_EMAIL (password verified)" });
        } else {
          log.warn("admin.bootstrap_skipped", { email: adminEmail, reason: "An account with this email exists but ADMIN_PASSWORD does not match it." });
        }
      }
    }
  }
  if (activeAdmins(await usersStore.all()).length === 0) {
    log.warn("admin.none", { hint: "No administrator yet. Set ADMIN_EMAIL and ADMIN_PASSWORD, or run: npm run admin -- promote <email>" });
  }
}

export async function createSession(userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  await sessionsStore.update((s) => {
    for (const [k, v] of Object.entries(s)) if (v.expiresAt < now) delete s[k]; // prune expired
    s[tokenHash(token)] = { userId, expiresAt: now + config.sessionDays * 86_400_000 };
    return s;
  });
  return token;
}

/** Logs a user out everywhere (optionally keeping one session). Returns how many sessions were removed. */
export async function revokeSessions(userId: string, keepTokenHash?: string): Promise<number> {
  let removed = 0;
  await sessionsStore.update((s) => {
    for (const [k, v] of Object.entries(s)) {
      if (v.userId === userId && k !== keepTokenHash) {
        delete s[k];
        removed++;
      }
    }
    return s;
  });
  return removed;
}

export interface AuthedRequest extends Request {
  user: StoredUser;
  tokenHash: string;
}

/** Rejects the request with 401 unless it carries a valid, unexpired session of an enabled account. */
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
    if (user.disabled) return res.status(401).json({ error: "This account has been disabled. Please contact your administrator." });
    (req as AuthedRequest).user = user;
    (req as AuthedRequest).tokenHash = th;
    next();
  } catch (err) {
    next(err);
  }
}

/** Use after requireAuth. 403 unless the signed-in user is an admin. */
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const u = (req as AuthedRequest).user;
  if (!u || accessRoleOf(u) !== "admin") return res.status(403).json({ error: "Only administrators can do this." });
  next();
}

/** Use after requireAuth. Blocks everything except /api/auth/* until a reset password has been changed. */
export function requirePasswordCurrent(req: Request, res: Response, next: NextFunction) {
  const u = (req as AuthedRequest).user;
  if (u?.mustChangePassword) return res.status(403).json({ error: "Please choose a new password first.", code: "PASSWORD_CHANGE_REQUIRED" });
  next();
}

export const authRouter = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, max: 20, keyFn: (req) => `login:${req.ip}`, message: "Too many login attempts. Please wait 15 minutes." });
const passwordLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, keyFn: (req) => `pw:${(req as AuthedRequest).user?.id || req.ip}`, message: "Too many attempts. Please wait 15 minutes." });

authRouter.post("/register", loginLimiter, async (req, res, next) => {
  try {
    const name = cleanText(req.body?.name);
    const email = cleanText(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!name) return res.status(400).json({ error: "Please enter your full name." });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Please enter a valid email address." });
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    // New accounts are always plain users; an admin can promote them later.
    const u = await createUser({ name, email, password, role: cleanText(req.body?.role), company: cleanText(req.body?.company), accessRole: "user" });
    await audit("auth.register", { actor: u, target: u, req });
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
    if (!user || !ok) {
      await audit("auth.login_failed", { target: user, detail: user ? "Wrong password" : `Unknown email: ${email.slice(0, 80)}`, req });
      return res.status(401).json({ error: "Invalid email or password. Please try again." });
    }
    // Only reveal "disabled" to someone who knows the password.
    if (user.disabled) return res.status(403).json({ error: "This account has been disabled. Please contact your administrator." });
    // The /admin sign-in page asks for an admin session; other accounts get no session at all.
    if (req.body?.adminOnly === true && accessRoleOf(user) !== "admin") {
      await audit("auth.login_failed", { target: user, detail: "Admin sign-in with a non-admin account", req });
      return res.status(403).json({ error: "This account does not have administrator access." });
    }
    const token = await createSession(user.id);
    const now = new Date().toISOString();
    await usersStore.update((all) => all.map((u) => (u.id === user.id ? { ...u, lastLoginAt: now } : u)));
    await audit("auth.login", { actor: user, target: user, req });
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

/** Change your own password. Signs out every other session. */
authRouter.post("/password", requireAuth, passwordLimiter, async (req, res, next) => {
  try {
    const me = (req as AuthedRequest).user;
    const current = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const next_ = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    if (!(await verifyPassword(current, me))) return res.status(400).json({ error: "Your current password is not correct." });
    const problem = passwordProblem(next_);
    if (problem) return res.status(400).json({ error: problem });
    if (next_ === current) return res.status(400).json({ error: "Please choose a password different from the current one." });
    const { hash, salt } = await hashPassword(next_);
    let updated: StoredUser | undefined;
    await usersStore.update((all) =>
      all.map((u) => {
        if (u.id !== me.id) return u;
        const { mustChangePassword: _drop, ...rest } = u;
        updated = { ...rest, passwordHash: hash, salt };
        return updated;
      })
    );
    const signedOut = await revokeSessions(me.id, (req as AuthedRequest).tokenHash);
    await audit("auth.password_changed", { actor: me, target: me, detail: signedOut ? `${signedOut} other session(s) signed out` : undefined, req });
    res.json({ user: publicProfile(updated!), signedOutSessions: signedOut });
  } catch (err) {
    next(err);
  }
});

authRouter.patch("/profile", requireAuth, requirePasswordCurrent, async (req, res, next) => {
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
        // accessRole is deliberately not read from the body: users cannot change their own access.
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

authRouter.patch("/preferences", requireAuth, requirePasswordCurrent, async (req, res, next) => {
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
