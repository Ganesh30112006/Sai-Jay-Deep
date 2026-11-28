// Security audit log: who did what to which account, and when. Stored in DATA_DIR/audit.json
// (newest 5000 entries) and also written to the server log. Never contains passwords or tokens.
import crypto from "crypto";
import type { Request } from "express";
import { auditStore, type StoredUser } from "./store";
import { log, errInfo } from "./logger";
import type { AuditAction, AuditEntry } from "../src/types";

type Who = Pick<StoredUser, "id" | "email"> | null | undefined;

export async function audit(action: AuditAction, opts: { actor?: Who; target?: Who; detail?: string; req?: Request } = {}): Promise<void> {
  const entry: AuditEntry = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    action,
    actorId: opts.actor?.id ?? null,
    actorEmail: opts.actor?.email ?? null,
    ...(opts.target ? { targetId: opts.target.id, targetEmail: opts.target.email } : {}),
    ...(opts.detail ? { detail: opts.detail.slice(0, 300) } : {}),
    ...(opts.req?.ip ? { ip: opts.req.ip } : {}),
  };
  log.info("audit", { ...entry, id: undefined });
  try {
    await auditStore.append(entry);
  } catch (err) {
    // An audit failure must not block the action, but it must be visible.
    log.error("audit.write_failed", { action, ...errInfo(err) });
  }
}
