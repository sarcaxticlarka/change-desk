import { prisma } from "../../lib/prisma.js";
import { notFound } from "../../lib/errors.js";
import type { RequestContext } from "../../domain/context.js";

/**
 * Tenant isolation rule: every lookup includes `orgId: ctx.orgId`.
 * A project from another org is indistinguishable from a missing one (404).
 */
export async function getProjectOrThrow(ctx: RequestContext, projectId: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId, orgId: ctx.orgId } });
  if (!project) throw notFound("Project");
  return project;
}

export async function listProjects(ctx: RequestContext) {
  const projects = await prisma.project.findMany({
    where: { orgId: ctx.orgId },
    orderBy: { createdAt: "asc" },
    include: {
      _count: { select: { documents: true } },
      documents: { orderBy: { versionNumber: "desc" }, take: 1, select: { versionNumber: true, createdAt: true } },
    },
  });
  const pending = await prisma.changeItem.groupBy({
    by: ["projectId"],
    where: { orgId: ctx.orgId, status: "PENDING" },
    _count: { _all: true },
  });
  const pendingBy = new Map(pending.map((p) => [p.projectId, p._count._all]));
  return projects.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    location: p.location,
    coverImage: p.coverImage,
    versionCount: p._count.documents,
    latestVersion: p.documents[0]?.versionNumber ?? null,
    lastUploadAt: p.documents[0]?.createdAt ?? null,
    pendingChanges: pendingBy.get(p.id) ?? 0,
  }));
}

export async function getProjectDetail(ctx: RequestContext, projectId: string) {
  const project = await getProjectOrThrow(ctx, projectId);
  const facts = await prisma.projectFact.findMany({
    where: { orgId: ctx.orgId, projectId },
    orderBy: { field: "asc" },
    include: { sourceChange: { select: { decidedAt: true, oldValue: true } } },
  });
  return {
    ...project,
    currentFacts: facts.map((f) => ({
      field: f.field,
      value: f.value,
      previousValue: f.sourceChange.oldValue,
      approvedAt: f.sourceChange.decidedAt,
      changeId: f.sourceChangeItemId,
    })),
  };
}
