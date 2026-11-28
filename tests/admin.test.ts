// Access roles over real HTTP: a small Express app with the same auth/admin wiring as server.ts.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cfa-admin-"));
process.env.LOG_LEVEL = "error";
process.env.ADMIN_EMAIL = "root@example.com";
process.env.ADMIN_PASSWORD = "bootstrap-pass-1";

const express = (await import("express")).default;
const auth = await import("../server/auth.ts");
const { adminRouter } = await import("../server/admin.ts");
const { usersStore, auditStore } = await import("../server/store.ts");

const app = express();
app.use(express.json());
const isPublic = (p: string) => p.startsWith("/auth/");
app.use("/api", (req, res, next) => (isPublic(req.path) ? next() : auth.requireAuth(req, res, next)));
app.use("/api", (req, res, next) => (isPublic(req.path) ? next() : auth.requirePasswordCurrent(req, res, next)));
app.use("/api/auth", auth.authRouter);
app.use("/api/admin", auth.requireAdmin, adminRouter);
app.get("/api/feedback", (_req, res) => res.json({ items: [] }));

let base = "";
let server: any;
before(async () => {
  await auth.bootstrapAdmin();
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, p: string, body?: unknown, token?: string) {
  const res = await fetch(base + p, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}
const loginAs = async (email: string, password: string, adminOnly = false) => call("POST", "/api/auth/login", { email, password, adminOnly });
const userId = async (email: string) => (await usersStore.all()).find((u) => u.email === email)!.id;

let rootToken = "";

test("first admin is created from ADMIN_EMAIL and must change the password", async () => {
  const r = await loginAs("root@example.com", "bootstrap-pass-1", true);
  assert.equal(r.status, 200);
  assert.equal(r.body.user.accessRole, "admin");
  assert.equal(r.body.user.mustChangePassword, true);
  // Nothing but /api/auth works until the password is changed.
  const blocked = await call("GET", "/api/admin/overview", undefined, r.body.token);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, "PASSWORD_CHANGE_REQUIRED");
  const changed = await call("POST", "/api/auth/password", { currentPassword: "bootstrap-pass-1", newPassword: "root-pass-2026" }, r.body.token);
  assert.equal(changed.status, 200);
  assert.equal(changed.body.user.mustChangePassword, undefined);
  rootToken = r.body.token;
  assert.equal((await call("GET", "/api/admin/overview", undefined, rootToken)).status, 200);
});

test("new registrations are normal users and cannot use the admin API or the admin sign-in", async () => {
  // A client trying to register itself as admin is ignored.
  assert.equal((await call("POST", "/api/auth/register", { name: "Ravi", email: "ravi@example.com", password: "ravi-pass-1", accessRole: "admin" })).status, 201);
  const normal = await loginAs("ravi@example.com", "ravi-pass-1");
  assert.equal(normal.body.user.accessRole, "user");
  assert.equal((await call("GET", "/api/admin/overview", undefined, normal.body.token)).status, 403);
  assert.equal((await call("PATCH", `/api/admin/users/${await userId("ravi@example.com")}`, { accessRole: "admin" }, normal.body.token)).status, 403);
  // Profile updates cannot raise your own access either.
  await call("PATCH", "/api/auth/profile", { name: "Ravi", accessRole: "admin" }, normal.body.token);
  assert.equal((await usersStore.all()).find((u) => u.email === "ravi@example.com")!.accessRole, "user");
  // The /admin sign-in page gets no session for a normal account.
  const adminLogin = await loginAs("ravi@example.com", "ravi-pass-1", true);
  assert.equal(adminLogin.status, 403);
  assert.equal(adminLogin.body.token, undefined);
  // Without a token: 401.
  assert.equal((await call("GET", "/api/admin/overview")).status, 401);
});

test("admin can promote, and the last active admin is protected", async () => {
  const raviId = await userId("ravi@example.com");
  const rootId = await userId("root@example.com");
  // Cannot change own access.
  assert.equal((await call("PATCH", `/api/admin/users/${rootId}`, { accessRole: "user" }, rootToken)).status, 400);
  // Promote Ravi, then Ravi demotes root: allowed because Ravi stays an active admin.
  assert.equal((await call("PATCH", `/api/admin/users/${raviId}`, { accessRole: "admin" }, rootToken)).status, 200);
  const ravi = await loginAs("ravi@example.com", "ravi-pass-1", true);
  assert.equal(ravi.status, 200);
  assert.equal((await call("PATCH", `/api/admin/users/${rootId}`, { accessRole: "user" }, ravi.body.token)).status, 200);
  // Root is no longer an admin: the same session is refused at once.
  assert.equal((await call("GET", "/api/admin/overview", undefined, rootToken)).status, 403);
  assert.equal((await usersStore.all()).filter((u) => u.accessRole === "admin" && !u.disabled).length, 1);
  // Give root admin back for the next tests.
  assert.equal((await call("PATCH", `/api/admin/users/${rootId}`, { accessRole: "admin" }, ravi.body.token)).status, 200);
  const overview = await call("GET", "/api/admin/overview", undefined, ravi.body.token);
  assert.equal(overview.body.totals.admins, 2);
  assert.ok(!JSON.stringify(overview.body).includes("passwordHash"), "no password hashes in the API");
});

test("the only active admin cannot remove themselves, and disabled admins cannot log in", async () => {
  const rootId = await userId("root@example.com");
  const raviId = await userId("ravi@example.com");
  const ravi = (await loginAs("ravi@example.com", "ravi-pass-1", true)).body.token;
  // Make Ravi the only admin.
  assert.equal((await call("PATCH", `/api/admin/users/${rootId}`, { accessRole: "user" }, ravi)).status, 200);
  assert.equal((await call("DELETE", `/api/admin/users/${raviId}`, undefined, ravi)).status, 400);
  assert.equal((await call("PATCH", `/api/admin/users/${raviId}`, { disabled: true }, ravi)).status, 400);
  // Two admins again: one may disable the other, who then cannot log in.
  assert.equal((await call("PATCH", `/api/admin/users/${rootId}`, { accessRole: "admin" }, ravi)).status, 200);
  const root = (await loginAs("root@example.com", "root-pass-2026", true)).body.token;
  assert.equal((await call("PATCH", `/api/admin/users/${raviId}`, { disabled: true }, root)).status, 200);
  assert.equal((await loginAs("ravi@example.com", "ravi-pass-1")).status, 403);
  assert.equal((await call("PATCH", `/api/admin/users/${raviId}`, { disabled: false }, root)).status, 200);
});

test("disable signs the user out; reset password forces a change; delete removes the account", async () => {
  await call("POST", "/api/auth/register", { name: "Meena", email: "meena@example.com", password: "meena-pass-1" });
  const meena = (await loginAs("meena@example.com", "meena-pass-1")).body.token;
  const id = await userId("meena@example.com");
  const root = (await loginAs("root@example.com", "root-pass-2026", true)).body.token;

  assert.equal((await call("PATCH", `/api/admin/users/${id}`, { disabled: true }, root)).status, 200);
  assert.equal((await call("GET", "/api/feedback", undefined, meena)).status, 401, "existing session ended");
  assert.equal((await loginAs("meena@example.com", "meena-pass-1")).status, 403);
  assert.equal((await loginAs("meena@example.com", "wrong-password")).status, 401, "disabled is only revealed with the right password");
  assert.equal((await call("PATCH", `/api/admin/users/${id}`, { disabled: false }, root)).status, 200);

  const reset = await call("POST", `/api/admin/users/${id}/reset-password`, {}, root);
  assert.equal(reset.status, 200);
  assert.match(reset.body.temporaryPassword, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
  assert.equal((await loginAs("meena@example.com", "meena-pass-1")).status, 401, "old password no longer works");
  const temp = await loginAs("meena@example.com", reset.body.temporaryPassword);
  assert.equal(temp.body.user.mustChangePassword, true);
  assert.equal((await call("GET", "/api/feedback", undefined, temp.body.token)).status, 403);
  assert.equal((await call("POST", "/api/auth/password", { currentPassword: reset.body.temporaryPassword, newPassword: "meena-new-1" }, temp.body.token)).status, 200);
  assert.equal((await call("GET", "/api/feedback", undefined, temp.body.token)).status, 200);

  assert.equal((await call("DELETE", `/api/admin/users/${id}`, undefined, root)).status, 200);
  assert.equal((await loginAs("meena@example.com", "meena-new-1")).status, 401);
  assert.equal((await call("DELETE", `/api/admin/users/${id}`, undefined, root)).status, 404);
});

test("admin actions and logins are in the audit log, without secrets", async () => {
  const entries = await auditStore.list(1000);
  const actions = new Set(entries.map((e) => e.action));
  for (const a of ["system.admin_bootstrap", "auth.login", "auth.login_failed", "auth.password_changed", "admin.role_changed", "admin.user_disabled", "admin.user_enabled", "admin.password_reset", "admin.user_deleted"]) {
    assert.ok(actions.has(a as any), `missing ${a}`);
  }
  const raw = JSON.stringify(entries);
  for (const secret of ["meena-pass-1", "meena-new-1", "root-pass-2026", "bootstrap-pass-1"]) assert.ok(!raw.includes(secret), `audit contains ${secret}`);
});

test("ADMIN_EMAIL never promotes an existing account with a different password", async () => {
  await call("POST", "/api/auth/register", { name: "Squatter", email: "boss@example.com", password: "squatter-pass" });
  process.env.ADMIN_EMAIL = "boss@example.com";
  const { config } = await import("../server/config.ts");
  config.adminEmail = "boss@example.com";
  config.adminPassword = "real-boss-pass";
  await auth.bootstrapAdmin();
  assert.equal((await usersStore.all()).find((u) => u.email === "boss@example.com")!.accessRole, "user");
});
