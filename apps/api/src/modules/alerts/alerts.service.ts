import { prisma } from "../../lib/prisma.js";
import { notFound } from "../../lib/errors.js";
import type { RequestContext } from "../../domain/context.js";
import { can } from "../../domain/rbac.js";

/** Users see alerts for their own department; reviewers/admins see all in their org. */
function visibleTo(ctx: RequestContext) {
  return {
    orgId: ctx.orgId,
    ...(can(ctx.role, "alert:read_all") ? {} : { department: ctx.department }),
  };
}

export async function listAlerts(ctx: RequestContext, opts: { unreadOnly?: boolean } = {}) {
  const alerts = await prisma.alert.findMany({
    where: { ...visibleTo(ctx), ...(opts.unreadOnly ? { reads: { none: { userId: ctx.userId } } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      project: { select: { id: true, name: true } },
      reads: { where: { userId: ctx.userId }, select: { readAt: true } },
    },
  });
  return alerts.map(({ reads, ...a }) => ({ ...a, read: reads.length > 0 }));
}

export async function unreadCount(ctx: RequestContext) {
  return prisma.alert.count({ where: { ...visibleTo(ctx), reads: { none: { userId: ctx.userId } } } });
}

export async function markRead(ctx: RequestContext, alertId: string) {
  const alert = await prisma.alert.findFirst({ where: { id: alertId, ...visibleTo(ctx) } });
  if (!alert) throw notFound("Alert");
  await prisma.alertRead.upsert({
    where: { alertId_userId: { alertId, userId: ctx.userId } },
    create: { alertId, userId: ctx.userId },
    update: {},
  });
}

export async function markAllRead(ctx: RequestContext) {
  const unread = await prisma.alert.findMany({ where: { ...visibleTo(ctx), reads: { none: { userId: ctx.userId } } }, select: { id: true } });
  for (const a of unread) {
    await prisma.alertRead.upsert({ where: { alertId_userId: { alertId: a.id, userId: ctx.userId } }, create: { alertId: a.id, userId: ctx.userId }, update: {} });
  }
  return unread.length;
}
