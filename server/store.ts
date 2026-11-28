// Small JSON-file store. Each file is written atomically (temp file + rename) and writes to the
// same file are queued, so concurrent requests cannot corrupt it.
import fs from "fs/promises";
import path from "path";
import { config } from "./config";
import type { AccessRole, AuditEntry, FeedbackItem, UserPreferences } from "../src/types";

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  role: string;
  company: string;
  passwordHash: string; // scrypt, hex
  salt: string; // hex
  createdAt: string;
  preferences: UserPreferences;
  /** Missing on accounts created before roles existed; treated as "user". */
  accessRole?: AccessRole;
  disabled?: boolean;
  mustChangePassword?: boolean;
  lastLoginAt?: string;
}

export const accessRoleOf = (u: Pick<StoredUser, "accessRole">): AccessRole => (u.accessRole === "admin" ? "admin" : "user");
/** Admins that can still log in. The last one can never be demoted, disabled or deleted. */
export const activeAdmins = (users: StoredUser[]) => users.filter((u) => accessRoleOf(u) === "admin" && !u.disabled);

export interface StoredSession {
  userId: string;
  expiresAt: number;
}

const queues = new Map<string, Promise<unknown>>();

function withLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(file) || Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(file, next.catch(() => undefined));
  return next;
}

async function readJSON<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch (err: any) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

async function writeJSON(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 1), "utf8");
  await fs.rename(tmp, file);
}

/** Read-modify-write under a per-file lock. */
export function update<T>(file: string, fallback: T, fn: (data: T) => T | Promise<T>): Promise<T> {
  return withLock(file, async () => {
    const data = await readJSON(file, fallback);
    const next = await fn(data);
    await writeJSON(file, next);
    return next;
  });
}

export function read<T>(file: string, fallback: T): Promise<T> {
  return withLock(file, () => readJSON(file, fallback));
}

export const files = {
  users: () => path.join(config.dataDir, "users.json"),
  sessions: () => path.join(config.dataDir, "sessions.json"),
  audit: () => path.join(config.dataDir, "audit.json"),
  feedback: (userId: string) => path.join(config.dataDir, "feedback", `${userId.replace(/[^a-zA-Z0-9_-]/g, "")}.json`),
};

export const usersStore = {
  all: () => read<StoredUser[]>(files.users(), []),
  update: (fn: (users: StoredUser[]) => StoredUser[] | Promise<StoredUser[]>) => update<StoredUser[]>(files.users(), [], fn),
};

export const sessionsStore = {
  all: () => read<Record<string, StoredSession>>(files.sessions(), {}),
  update: (fn: (s: Record<string, StoredSession>) => Record<string, StoredSession>) => update(files.sessions(), {}, fn),
};

export const feedbackStore = {
  list: (userId: string) => read<FeedbackItem[]>(files.feedback(userId), []),
  update: (userId: string, fn: (items: FeedbackItem[]) => FeedbackItem[]) => update<FeedbackItem[]>(files.feedback(userId), [], fn),
  /** Deletes the user's feedback file (used when an account is deleted). */
  remove: (userId: string) => withLock(files.feedback(userId), () => fs.rm(files.feedback(userId), { force: true })),
};

const AUDIT_MAX = 5000;
export const auditStore = {
  /** Newest first. */
  list: async (limit = 200) => (await read<AuditEntry[]>(files.audit(), [])).slice(-limit).reverse(),
  append: (e: AuditEntry) => update<AuditEntry[]>(files.audit(), [], (all) => [...all, e].slice(-AUDIT_MAX)),
};
