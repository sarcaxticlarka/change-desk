import { prisma, type Tx } from "../../lib/prisma.js";
import { logger } from "../../lib/logger.js";
import type { RequestContext } from "../../domain/context.js";

interface AuditInput {
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Append-only audit trail. Failure to audit never breaks the user's request,
 * but it is logged loudly.
 */
export async function audit(
  ctx: { orgId?: string | null; userId?: string | null; ip?: string | null } | null,
  action: string,
  input: AuditInput = {},
  db: Tx | typeof prisma = prisma,
) {
  try {
    await db.auditLog.create({
      data: {
        orgId: ctx?.orgId ?? null,
        actorId: ctx?.userId ?? null,
        ip: ctx?.ip ?? null,
        action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      },
    });
  } catch (err) {
    logger.error({ err, action }, "Failed to write audit log");
  }
}

export async function listAudit(ctx: RequestContext, limit = 100) {
  const rows = await prisma.auditLog.findMany({
    where: { orgId: ctx.orgId },
    orderBy: { createdAt: "desc" },
    take: Math.min(limit, 500),
  });
  const actorIds = [...new Set(rows.map((r) => r.actorId).filter(Boolean))] as string[];
  const actors = await prisma.user.findMany({ where: { id: { in: actorIds }, orgId: ctx.orgId }, select: { id: true, name: true } });
  const nameOf = new Map(actors.map((a) => [a.id, a.name]));
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    actor: r.actorId ? nameOf.get(r.actorId) ?? "Unknown" : "System",
    entityType: r.entityType,
    entityId: r.entityId,
    metadata: r.metadata ? JSON.parse(r.metadata) : null,
    createdAt: r.createdAt,
  }));
}
