// Admin API (/api/admin/*). Mounted behind requireAuth + requireAdmin, so every route here is admin-only.
// Safety rules: an admin cannot change, disable or delete their own account here, and the last active
// admin can never be demoted, disabled or deleted. Every change is written to the audit log.
import express, { type Request, type Response, type NextFunction } from "express";
import { usersStore, sessionsStore, feedbackStore, auditStore, accessRoleOf, activeAdmins, type StoredUser } from "./store";
import { hashPassword, revokeSessions, temporaryPassword, type AuthedRequest } from "./auth";
import { audit } from "./audit";
import type { AccessRole, AdminOverview, AdminUserRow } from "../src/types";

export const adminRouter = express.Router();

const asyncRoute = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  fn(req, res).catch(next);

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const me = (req: Request) => (req as AuthedRequest).user;

adminRouter.get(
  "/overview",
  asyncRoute(async (_req, res) => {
    const users = await usersStore.all();
    const sessions = Object.values(await sessionsStore.all());
    const now = Date.now();
    const rows: AdminUserRow[] = await Promise.all(
      users.map(async (u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        company: u.company,
        accessRole: accessRoleOf(u),
        disabled: !!u.disabled,
        mustChangePassword: !!u.mustChangePassword,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt || null,
        feedbackCount: (await feedbackStore.list(u.id)).length,
        activeSessions: sessions.filter((s) => s.userId === u.id && s.expiresAt > now).length,
      }))
    );
    rows.sort((a, b) => (a.accessRole === b.accessRole ? a.createdAt.localeCompare(b.createdAt) : a.accessRole === "admin" ? -1 : 1));
    const body: AdminOverview = {
      users: rows,
      totals: {
        users: rows.length,
        admins: rows.filter((r) => r.accessRole === "admin").length,
        disabled: rows.filter((r) => r.disabled).length,
        feedback: rows.reduce((n, r) => n + r.feedbackCount, 0),
      },
    };
    res.json(body);
  })
);

/** Change access role and/or disabled state. Body: { accessRole?: "admin"|"user", disabled?: boolean } */
adminRouter.patch(
  "/users/:id",
  asyncRoute(async (req, res) => {
    const actor = me(req);
    const id = String(req.params.id);
    const wantRole = req.body?.accessRole;
    const wantDisabled = req.body?.disabled;
    if (wantRole !== undefined && wantRole !== "admin" && wantRole !== "user") return res.status(400).json({ error: "accessRole must be admin or user." });
    if (wantDisabled !== undefined && typeof wantDisabled !== "boolean") return res.status(400).json({ error: "disabled must be true or false." });
    if (wantRole === undefined && wantDisabled === undefined) return res.status(400).json({ error: "Nothing to change." });
    if (id === actor.id) return res.status(400).json({ error: "You cannot change your own access. Ask another administrator." });

    let before: StoredUser | undefined;
    let after: StoredUser | undefined;
    try {
      await usersStore.update((users) => {
        before = users.find((u) => u.id === id);
        if (!before) throw new HttpError(404, "User not found.");
        after = { ...before, ...(wantRole ? { accessRole: wantRole as AccessRole } : {}), ...(wantDisabled !== undefined ? { disabled: wantDisabled } : {}) };
        const next = users.map((u) => (u.id === id ? after! : u));
        if (activeAdmins(next).length === 0) throw new HttpError(409, "There must always be at least one active administrator.");
        return next;
      });
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
      throw err;
    }

    if (wantRole && accessRoleOf(before!) !== wantRole) {
      await audit("admin.role_changed", { actor, target: after, detail: `${accessRoleOf(before!)} -> ${wantRole}`, req });
    }
    if (wantDisabled !== undefined && !!before!.disabled !== wantDisabled) {
      const signedOut = wantDisabled ? await revokeSessions(id) : 0;
      await audit(wantDisabled ? "admin.user_disabled" : "admin.user_enabled", { actor, target: after, detail: wantDisabled ? `${signedOut} session(s) signed out` : undefined, req });
    }
    res.json({ ok: true });
  })
);

/** Sets a one-time password, signs the user out everywhere, and forces a new password at next login. */
adminRouter.post(
  "/users/:id/reset-password",
  asyncRoute(async (req, res) => {
    const actor = me(req);
    const id = String(req.params.id);
    if (id === actor.id) return res.status(400).json({ error: "Use Settings to change your own password." });
    const temp = temporaryPassword();
    const { hash, salt } = await hashPassword(temp);
    let target: StoredUser | undefined;
    await usersStore.update((users) =>
      users.map((u) => {
        if (u.id !== id) return u;
        target = { ...u, passwordHash: hash, salt, mustChangePassword: true };
        return target;
      })
    );
    if (!target) return res.status(404).json({ error: "User not found." });
    const signedOut = await revokeSessions(id);
    await audit("admin.password_reset", { actor, target, detail: `${signedOut} session(s) signed out`, req });
    // Shown once to the admin; never stored in plain text or logged.
    res.json({ temporaryPassword: temp });
  })
);

/** Deletes the account, its sessions and all of its feedback. */
adminRouter.delete(
  "/users/:id",
  asyncRoute(async (req, res) => {
    const actor = me(req);
    const id = String(req.params.id);
    if (id === actor.id) return res.status(400).json({ error: "You cannot delete your own account here." });
    let target: StoredUser | undefined;
    try {
      await usersStore.update((users) => {
        target = users.find((u) => u.id === id);
        if (!target) throw new HttpError(404, "User not found.");
        const next = users.filter((u) => u.id !== id);
        if (activeAdmins(next).length === 0) throw new HttpError(409, "There must always be at least one active administrator.");
        return next;
      });
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
      throw err;
    }
    const count = (await feedbackStore.list(id)).length;
    await revokeSessions(id);
    await feedbackStore.remove(id);
    await audit("admin.user_deleted", { actor, target, detail: `${count} feedback item(s) deleted`, req });
    res.json({ ok: true });
  })
);

adminRouter.get(
  "/audit",
  asyncRoute(async (req, res) => {
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 200));
    res.json({ entries: await auditStore.list(limit) });
  })
);
