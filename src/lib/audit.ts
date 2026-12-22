import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { clientIp } from "@/lib/security/client-ip";

export type AuditAction =
  | "login.success" | "login.failure" | "login.locked" | "logout"
  | "setup.completed" | "password.changed"
  | "channel.created" | "channel.updated" | "channel.deleted" | "channel.token_changed" | "channel.oauth_connected"
  | "ai.settings_changed" | "sync.manual" | "sync.cron"
  | "data.manual_saved" | "data.manual_deleted" | "data.imported";

type Actor = { role?: string | null };

/** Append an audit record. Never throws: auditing must not break the action itself. */
export async function audit(
  action: AuditAction,
  opts: { req?: NextRequest; actor?: Actor | null; target?: string; success?: boolean; meta?: Record<string, unknown> } = {}
) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        actorRole: opts.actor?.role ?? null,
        target: opts.target?.slice(0, 300) ?? null,
        success: opts.success ?? true,
        ip: opts.req ? clientIp(opts.req) : null,
        meta: opts.meta ? JSON.stringify(opts.meta).slice(0, 2000) : null,
      },
    });
  } catch (e) {
    logger.error("audit write failed", { action, error: e instanceof Error ? e.message : String(e) });
  }
}
