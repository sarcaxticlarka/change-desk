import { prisma } from "../../lib/prisma.js";
import { badRequest, conflict, forbidden, notFound } from "../../lib/errors.js";
import { parseJson } from "../../lib/json.js";
import type { RequestContext } from "../../domain/context.js";
import { can, type Department } from "../../domain/rbac.js";
import { readSettings } from "../../domain/org-config.js";
import type { ParsedImpact } from "../../ai/change-summary.js";
import { audit } from "../audit/audit.service.js";

export const CHANGE_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];

const changeInclude = {
  project: { select: { id: true, name: true, code: true } },
  comparison: {
    select: {
      id: true,
      createdBy: { select: { name: true } },
      baseVersion: { select: { versionNumber: true } },
      targetVersion: { select: { versionNumber: true } },
    },
  },
  decisions: { orderBy: { createdAt: "desc" as const }, include: { reviewer: { select: { name: true } } } },
};

type ChangeRow = Awaited<ReturnType<typeof prisma.changeItem.findMany<{ include: typeof changeInclude }>>>[number];
const present = (c: ChangeRow) => ({ ...c, impacts: parseJson<ParsedImpact[]>(c.impacts, []) });

/**
 * Users without `change:read_pending` (Marketing, Sales) can only ever see
 * APPROVED changes — enforced here, whatever status they ask for.
 */
export async function listChanges(
  ctx: RequestContext,
  filter: { status?: ChangeStatus; projectId?: string; verification?: "VERIFIED" | "UNVERIFIED" },
) {
  const canSeeUnapproved = can(ctx.role, "change:read_pending");
  if (!canSeeUnapproved && filter.status && filter.status !== "APPROVED") throw forbidden("You can only view approved changes");
  const status = canSeeUnapproved ? filter.status : "APPROVED";

  const rows = await prisma.changeItem.findMany({
    where: {
      orgId: ctx.orgId,
      ...(status ? { status } : {}),
      ...(filter.projectId ? { projectId: filter.projectId } : {}),
      ...(filter.verification ? { verification: filter.verification } : {}),
    },
    orderBy: status === "APPROVED" ? { decidedAt: "desc" } : { createdAt: "desc" },
    include: changeInclude,
    take: 200,
  });
  return rows.map(present);
}

export async function getChange(ctx: RequestContext, changeId: string) {
  const row = await prisma.changeItem.findFirst({ where: { id: changeId, orgId: ctx.orgId }, include: changeInclude });
  if (!row || (row.status !== "APPROVED" && !can(ctx.role, "change:read_pending"))) throw notFound("Change");
  return present(row);
}

/**
 * The approval gate. Cannot be bypassed because:
 *  1. route requires `change:decide` (reviewers only) — checked server-side;
 *  2. the change is looked up with the caller's orgId;
 *  3. the status flip is a conditional update (WHERE status = 'PENDING'), so a
 *     change is decided exactly once even under concurrent requests;
 *  4. current values (ProjectFact) and alerts are written in the same
 *     transaction as the approval — no other code path writes them.
 */
export async function decideChange(
  ctx: RequestContext,
  changeId: string,
  input: { decision: "APPROVED" | "REJECTED"; comment?: string },
) {
  const comment = input.comment?.trim() || undefined;
  const change = await prisma.changeItem.findFirst({
    where: { id: changeId, orgId: ctx.orgId },
    include: { comparison: { select: { createdById: true } }, org: true, project: { select: { name: true } } },
  });
  if (!change) throw notFound("Change");
  if (change.status !== "PENDING") throw conflict(`This change was already ${change.status.toLowerCase()}`);

  const { approval, departments } = readSettings(change.org.settings);
  if (!approval.allowSelfApproval && change.comparison.createdById === ctx.userId && input.decision === "APPROVED") {
    throw forbidden("You ran this comparison, so another reviewer must approve it (approval.allowSelfApproval = false)");
  }
  if (input.decision === "REJECTED" && approval.requireCommentOnReject && !comment) throw badRequest("A comment is required to reject a change");
  if (input.decision === "APPROVED" && approval.requireCommentOnApprove && !comment) throw badRequest("A comment is required to approve a change");
  if (input.decision === "APPROVED" && change.verification === "UNVERIFIED" && approval.requireCommentForUnverified && !comment) {
    throw badRequest("This change could not be verified against the documents. Add a comment explaining why you are approving it.");
  }

  const impacts = parseJson<ParsedImpact[]>(change.impacts, []).filter((i) => departments.includes(i.department as Department));

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const { count } = await tx.changeItem.updateMany({
      where: { id: change.id, orgId: ctx.orgId, status: "PENDING" },
      data: { status: input.decision, decidedAt: now },
    });
    if (count === 0) throw conflict("This change was decided by someone else a moment ago");

    await tx.reviewDecision.create({
      data: { orgId: ctx.orgId, changeItemId: change.id, reviewerId: ctx.userId, decision: input.decision, comment },
    });

    if (input.decision === "APPROVED") {
      await tx.projectFact.upsert({
        where: { projectId_fieldKey: { projectId: change.projectId, fieldKey: change.fieldKey } },
        create: {
          orgId: ctx.orgId,
          projectId: change.projectId,
          fieldKey: change.fieldKey,
          field: change.field,
          value: change.newValue,
          sourceChangeItemId: change.id,
        },
        update: { field: change.field, value: change.newValue, sourceChangeItemId: change.id },
      });

      const from = change.oldValue ?? "—";
      const to = change.newValue ?? "removed";
      await tx.alert.createMany({
        data: impacts.map((i) => ({
          orgId: ctx.orgId,
          projectId: change.projectId,
          changeItemId: change.id,
          department: i.department,
          inferred: i.inferred,
          title: `${change.project.name}: ${change.field} changed`,
          body: `${from} → ${to}. ${change.suggestedAction}${i.reason ? ` (${i.inferred ? "AI-inferred impact" : "Stated impact"}: ${i.reason})` : ""}`,
        })),
      });
    }
    await audit(ctx, input.decision === "APPROVED" ? "change.approved" : "change.rejected", {
      entityType: "ChangeItem",
      entityId: change.id,
      metadata: { field: change.field, comment, alerts: input.decision === "APPROVED" ? impacts.map((i) => i.department) : [] },
    }, tx);
  });

  return getChange(ctx, change.id);
}
