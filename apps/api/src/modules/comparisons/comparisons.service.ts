import { prisma } from "../../lib/prisma.js";
import { badRequest, conflict, notFound, tooMany } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { parseJson } from "../../lib/json.js";
import { env } from "../../config/env.js";
import type { RequestContext } from "../../domain/context.js";
import { readSettings } from "../../domain/org-config.js";
import { AiError, type AiProvider } from "../../ai/types.js";
import { buildChangeSummaryPrompt, PROMPT_VERSION } from "../../ai/prompt.js";
import { parseComparison } from "../../ai/change-summary.js";
import { verifyEvidence, verifyUnchanged } from "../../ai/evidence.js";
import { getProjectOrThrow } from "../projects/projects.service.js";
import { audit } from "../audit/audit.service.js";

export type JobScheduler = (job: () => Promise<void>) => void;

export interface ComparisonDeps {
  ai: AiProvider;
  schedule: JobScheduler;
}

/** Default scheduler: run after the response is sent, in-process. */
export const backgroundScheduler: JobScheduler = (job) => {
  setImmediate(() => job().catch((err) => logger.error({ err }, "Background job crashed")));
};

/**
 * Creates a comparison record FIRST (status PENDING), then runs the AI call in
 * the background. Whatever happens to the AI call, the record survives and can
 * be retried; the HTTP request never hangs on the model.
 */
export async function startComparison(
  ctx: RequestContext,
  deps: ComparisonDeps,
  projectId: string,
  input: { baseVersionId?: string; targetVersionId?: string },
) {
  await getProjectOrThrow(ctx, projectId);
  await enforceDailyLimit(ctx);

  const versions = await prisma.documentVersion.findMany({
    where: { orgId: ctx.orgId, projectId },
    orderBy: { versionNumber: "desc" },
    select: { id: true, versionNumber: true },
  });
  if (versions.length < 2) throw badRequest("Upload at least two versions before running a comparison");

  const target = input.targetVersionId ? versions.find((v) => v.id === input.targetVersionId) : versions[0];
  const base = input.baseVersionId ? versions.find((v) => v.id === input.baseVersionId) : versions[1];
  if (!target || !base) throw notFound("Document version");
  if (base.versionNumber >= target.versionNumber) throw badRequest("The base version must be older than the target version");

  const existing = await prisma.comparison.findFirst({
    where: { orgId: ctx.orgId, baseVersionId: base.id, targetVersionId: target.id, status: { in: ["PENDING", "PROCESSING", "COMPLETED"] } },
  });
  if (existing) return { comparison: existing, reused: true };

  const comparison = await prisma.comparison.create({
    data: { orgId: ctx.orgId, projectId, baseVersionId: base.id, targetVersionId: target.id, createdById: ctx.userId },
  });
  await audit(ctx, "comparison.started", { entityType: "Comparison", entityId: comparison.id, metadata: { base: base.versionNumber, target: target.versionNumber } });
  deps.schedule(() => processComparison(comparison.id, deps.ai));
  return { comparison, reused: false };
}

export async function retryComparison(ctx: RequestContext, deps: ComparisonDeps, comparisonId: string) {
  const c = await prisma.comparison.findFirst({ where: { id: comparisonId, orgId: ctx.orgId } });
  if (!c) throw notFound("Comparison");
  if (c.status !== "FAILED") throw conflict(`Only failed comparisons can be retried (current status: ${c.status})`);
  await enforceDailyLimit(ctx);

  // Conditional update: two retry clicks cannot start two runs.
  const { count } = await prisma.comparison.updateMany({
    where: { id: c.id, orgId: ctx.orgId, status: "FAILED" },
    data: { status: "PENDING", errorCode: null, errorMessage: null },
  });
  if (count === 0) throw conflict("This comparison is already being retried");
  await audit(ctx, "comparison.retried", { entityType: "Comparison", entityId: c.id });
  deps.schedule(() => processComparison(c.id, deps.ai));
  return prisma.comparison.findUniqueOrThrow({ where: { id: c.id } });
}

/** The worker. Safe to call repeatedly; only acts on PENDING comparisons. */
export async function processComparison(comparisonId: string, ai: AiProvider) {
  const claimed = await prisma.comparison.updateMany({
    where: { id: comparisonId, status: "PENDING" },
    data: { status: "PROCESSING", attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return;

  const c = await prisma.comparison.findUniqueOrThrow({
    where: { id: comparisonId },
    include: { baseVersion: true, targetVersion: true, project: true, org: true },
  });
  const settings = readSettings(c.org.settings);
  const log = logger.child({ comparisonId, orgId: c.orgId, attempt: c.attempts });

  try {
    const prompt = buildChangeSummaryPrompt({
      projectName: c.project.name,
      baseVersion: c.baseVersion.versionNumber,
      targetVersion: c.targetVersion.versionNumber,
      baseText: c.baseVersion.content.slice(0, env.AI_MAX_INPUT_CHARS),
      targetText: c.targetVersion.content.slice(0, env.AI_MAX_INPUT_CHARS),
      departments: settings.departments,
    });
    log.info({ provider: new URL(env.AI_BASE_URL).host, model: env.AI_MODEL }, "calling AI provider");
    const result = await ai.completeJson(prompt);
    const parsed = parseComparison(result.content, settings.departments);
    const changes = parsed.changes.map((ch) => verifyEvidence(ch, c.baseVersion.content, c.targetVersion.content));
    const unchanged = verifyUnchanged(parsed.unchanged, c.baseVersion.content, c.targetVersion.content, changes.map((ch) => ch.field));

    await prisma.$transaction(async (tx) => {
      await tx.changeItem.createMany({
        data: changes.map((ch) => ({
          orgId: c.orgId,
          projectId: c.projectId,
          comparisonId: c.id,
          field: ch.field,
          fieldKey: ch.field.toLowerCase().replace(/\s+/g, " ").trim(),
          oldValue: ch.oldValue,
          newValue: ch.newValue,
          evidenceOld: ch.evidenceOld,
          evidenceNew: ch.evidenceNew,
          impacts: JSON.stringify(ch.impacts),
          suggestedAction: ch.suggestedAction,
          confidence: ch.confidence,
          verification: ch.verification,
          verificationNote: ch.verificationNote,
        })),
      });
      await tx.comparison.update({
        where: { id: c.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          unchanged: JSON.stringify(unchanged),
          model: result.model,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          latencyMs: result.latencyMs,
        },
      });
    });
    log.info({ changes: changes.length, latencyMs: result.latencyMs, tokens: (result.promptTokens ?? 0) + (result.completionTokens ?? 0), prompt: PROMPT_VERSION }, "comparison completed");
  } catch (err) {
    const code = err instanceof AiError ? err.code : "AI_UNAVAILABLE";
    const message = err instanceof AiError ? err.message : "Unexpected error while processing the comparison";
    log.warn({ err, code }, "comparison failed");
    await prisma.comparison.update({ where: { id: c.id }, data: { status: "FAILED", errorCode: code, errorMessage: message } });
  }
}

/** On boot: anything left PROCESSING/PENDING by a crash becomes FAILED (retryable). */
export async function recoverInterruptedComparisons() {
  const { count } = await prisma.comparison.updateMany({
    where: { status: { in: ["PROCESSING", "PENDING"] } },
    data: { status: "FAILED", errorCode: "INTERRUPTED", errorMessage: "The server restarted while this comparison was running. Retry it." },
  });
  if (count) logger.warn({ count }, "Marked interrupted comparisons as FAILED");
}

async function enforceDailyLimit(ctx: RequestContext) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
  const { ai } = readSettings(org.settings);
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const runs = await prisma.comparison.aggregate({ where: { orgId: ctx.orgId, createdAt: { gte: since } }, _sum: { attempts: true }, _count: true });
  const used = Math.max(runs._count, runs._sum.attempts ?? 0);
  if (used >= ai.dailyComparisonLimit) throw tooMany(`Daily AI comparison limit reached (${ai.dailyComparisonLimit}). Try again tomorrow or raise ai.dailyComparisonLimit.`);
}

export async function listComparisons(ctx: RequestContext, projectId: string) {
  await getProjectOrThrow(ctx, projectId);
  return prisma.comparison.findMany({
    where: { orgId: ctx.orgId, projectId },
    orderBy: { createdAt: "desc" },
    include: {
      baseVersion: { select: { versionNumber: true } },
      targetVersion: { select: { versionNumber: true } },
      createdBy: { select: { name: true } },
      _count: { select: { changes: true } },
    },
  });
}

export async function getComparison(ctx: RequestContext, comparisonId: string, includePending: boolean) {
  const c = await prisma.comparison.findFirst({
    where: { id: comparisonId, orgId: ctx.orgId },
    include: {
      project: { select: { id: true, name: true, code: true } },
      baseVersion: { select: { id: true, versionNumber: true, fileName: true, content: true } },
      targetVersion: { select: { id: true, versionNumber: true, fileName: true, content: true } },
      createdBy: { select: { id: true, name: true } },
      changes: {
        where: includePending ? {} : { status: "APPROVED" },
        orderBy: { createdAt: "asc" },
        include: { decisions: { include: { reviewer: { select: { name: true } } }, orderBy: { createdAt: "desc" } } },
      },
    },
  });
  if (!c) throw notFound("Comparison");
  return {
    ...c,
    unchanged: parseJson(c.unchanged ?? "[]", []),
    changes: c.changes.map((ch) => ({ ...ch, impacts: parseJson(ch.impacts, []) })),
  };
}
