import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { authenticate, ctxOf, requirePermission } from "../middleware/auth.js";
import { badRequest } from "../lib/errors.js";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { readSettings } from "../domain/org-config.js";
import { can, permissionsFor, ROLES } from "../domain/rbac.js";
import { getProjectDetail, listProjects } from "./projects/projects.service.js";
import { createTextVersion, getVersion, listVersions, uploadVersion } from "./documents/documents.service.js";
import { MAX_TYPED_CHARS, MAX_UPLOAD_BYTES } from "./documents/text-extractor.js";
import {
  getComparison,
  listComparisons,
  retryComparison,
  startComparison,
  type ComparisonDeps,
} from "./comparisons/comparisons.service.js";
import { CHANGE_STATUSES, decideChange, getChange, listChanges } from "./changes/changes.service.js";
import { listAlerts, markAllRead, markRead, unreadCount } from "./alerts/alerts.service.js";
import { listAudit } from "./audit/audit.service.js";

const Id = z.string().min(1).max(64);
const TypedVersionBody = z.object({ content: z.string().max(MAX_TYPED_CHARS * 2, "The text is too long") });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

/** Per-user throttle on AI-triggering endpoints (cost + abuse guard). */
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 6,
  keyGenerator: (req) => req.ctx?.userId ?? req.ip ?? "anon",
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many AI requests. Wait a minute and try again." } },
});

/**
 * All business routes. Every route: authenticate → requirePermission → service
 * (which scopes by ctx.orgId). Params/body/query are validated with zod.
 */
export function apiRouter(deps: ComparisonDeps) {
  const r = Router();
  r.use(authenticate);

  // --- Organisation config (branding, approval rules) ---
  r.get("/org/settings", requirePermission("org:read_settings"), async (req, res) => {
    const ctx = ctxOf(req);
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
    const users = await prisma.user.findMany({ where: { orgId: ctx.orgId }, select: { name: true, email: true, role: true, department: true } });
    res.json({
      slug: org.slug,
      name: org.name,
      settings: readSettings(org.settings),
      users,
      aiProvider: { model: env.AI_MODEL, configured: deps.ai.configured },
      // Only people allowed to invite see the code.
      inviteCode: can(ctx.role, "org:invite") ? org.inviteCode : null,
      // The exact permission map the server enforces, so the UI can show "who can do what".
      roles: ROLES.map((role) => ({ role, permissions: permissionsFor(role) })),
    });
  });

  r.get("/dashboard", requirePermission("project:read"), async (req, res) => {
    const ctx = ctxOf(req);
    const pendingAllowed = can(ctx.role, "change:read_pending");
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
    const settings = readSettings(org.settings);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const weekAgo = new Date(today.getTime() - 6 * 86400000);

    const [projects, byStatus, versions, comparisons, aiToday, alerts, unread, recent, weekChanges] = await Promise.all([
      listProjects(ctx),
      prisma.changeItem.groupBy({ by: ["status"], where: { orgId: ctx.orgId }, _count: { _all: true } }),
      prisma.documentVersion.count({ where: { orgId: ctx.orgId } }),
      prisma.comparison.count({ where: { orgId: ctx.orgId, status: "COMPLETED" } }),
      prisma.comparison.aggregate({
        where: { orgId: ctx.orgId, createdAt: { gte: today } },
        _count: true,
        _sum: { promptTokens: true, completionTokens: true },
      }),
      listAlerts(ctx),
      unreadCount(ctx),
      listChanges(ctx, { status: pendingAllowed ? undefined : "APPROVED" }),
      prisma.changeItem.findMany({
        where: { orgId: ctx.orgId, createdAt: { gte: weekAgo }, ...(pendingAllowed ? {} : { status: "APPROVED" }) },
        select: { createdAt: true, decidedAt: true, status: true },
      }),
    ]);
    const count = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;

    // Seven buckets (oldest → today): changes detected vs approved per UTC day.
    const activity = Array.from({ length: 7 }, (_, i) => {
      const start = new Date(weekAgo.getTime() + i * 86400000);
      const end = new Date(start.getTime() + 86400000);
      const inDay = (d: Date | null) => !!d && d >= start && d < end;
      return {
        date: start.toISOString().slice(0, 10),
        detected: weekChanges.filter((c) => inDay(c.createdAt)).length,
        approved: weekChanges.filter((c) => c.status === "APPROVED" && inDay(c.decidedAt)).length,
      };
    });

    res.json({
      projects,
      stats: { pending: pendingAllowed ? count("PENDING") : null, approved: count("APPROVED"), unreadAlerts: unread },
      pipeline: { versions, comparisons, pending: pendingAllowed ? count("PENDING") : null, approved: count("APPROVED"), rejected: pendingAllowed ? count("REJECTED") : null },
      aiUsage: {
        runsToday: aiToday._count,
        limit: settings.ai.dailyComparisonLimit,
        tokensToday: (aiToday._sum.promptTokens ?? 0) + (aiToday._sum.completionTokens ?? 0),
        model: env.AI_MODEL,
      },
      activity,
      recentAlerts: alerts.slice(0, 4),
      recentChanges: recent.slice(0, 6),
    });
  });

  // --- Projects & documents ---
  r.get("/projects", requirePermission("project:read"), async (req, res) => {
    res.json(await listProjects(ctxOf(req)));
  });
  r.get("/projects/:projectId", requirePermission("project:read"), async (req, res) => {
    res.json(await getProjectDetail(ctxOf(req), Id.parse(req.params.projectId)));
  });
  r.get("/projects/:projectId/versions", requirePermission("document:read"), async (req, res) => {
    res.json(await listVersions(ctxOf(req), Id.parse(req.params.projectId)));
  });
  r.post("/projects/:projectId/versions", requirePermission("document:upload"), upload.single("file"), async (req, res) => {
    if (!req.file) throw badRequest('Attach a file in the "file" field');
    const created = await uploadVersion(ctxOf(req), Id.parse(req.params.projectId), req.file);
    res.status(201).json(created);
  });
  r.post("/projects/:projectId/versions/text", requirePermission("document:upload"), async (req, res) => {
    const { content } = TypedVersionBody.parse(req.body);
    const created = await createTextVersion(ctxOf(req), Id.parse(req.params.projectId), content);
    res.status(201).json(created);
  });
  r.get("/versions/:versionId", requirePermission("document:read"), async (req, res) => {
    res.json(await getVersion(ctxOf(req), Id.parse(req.params.versionId)));
  });

  // --- AI comparisons ---
  r.get("/projects/:projectId/comparisons", requirePermission("document:read"), async (req, res) => {
    res.json(await listComparisons(ctxOf(req), Id.parse(req.params.projectId)));
  });
  r.post("/projects/:projectId/comparisons", requirePermission("comparison:run"), aiLimiter, async (req, res) => {
    const body = z.object({ baseVersionId: Id.optional(), targetVersionId: Id.optional() }).parse(req.body ?? {});
    const { comparison, reused } = await startComparison(ctxOf(req), deps, Id.parse(req.params.projectId), body);
    res.status(reused ? 200 : 202).json({ ...comparison, reused });
  });
  r.get("/comparisons/:comparisonId", requirePermission("project:read"), async (req, res) => {
    const ctx = ctxOf(req);
    const c = await getComparison(ctx, Id.parse(req.params.comparisonId), can(ctx.role, "change:read_pending"));
    // Raw document text contains values that are not approved yet: only roles that may read documents get it.
    if (!can(ctx.role, "document:read")) {
      c.baseVersion = { ...c.baseVersion, content: "" };
      c.targetVersion = { ...c.targetVersion, content: "" };
    }
    res.json(c);
  });
  r.post("/comparisons/:comparisonId/retry", requirePermission("comparison:run"), aiLimiter, async (req, res) => {
    res.status(202).json(await retryComparison(ctxOf(req), deps, Id.parse(req.params.comparisonId)));
  });

  // --- Change review ---
  r.get("/changes", requirePermission("feed:read"), async (req, res) => {
    const q = z
      .object({
        status: z.enum(CHANGE_STATUSES).optional(),
        projectId: Id.optional(),
        verification: z.enum(["VERIFIED", "UNVERIFIED"]).optional(),
      })
      .parse(req.query);
    res.json(await listChanges(ctxOf(req), q));
  });
  r.get("/changes/:changeId", requirePermission("feed:read"), async (req, res) => {
    res.json(await getChange(ctxOf(req), Id.parse(req.params.changeId)));
  });
  r.post("/changes/:changeId/decision", requirePermission("change:decide"), async (req, res) => {
    const body = z
      .object({ decision: z.enum(["APPROVED", "REJECTED"]), comment: z.string().max(1000).optional() })
      .parse(req.body);
    res.json(await decideChange(ctxOf(req), Id.parse(req.params.changeId), body));
  });

  // --- Alerts ---
  r.get("/alerts", requirePermission("alert:read"), async (req, res) => {
    const unreadOnly = req.query.unread === "true";
    res.json(await listAlerts(ctxOf(req), { unreadOnly }));
  });
  r.get("/alerts/unread-count", requirePermission("alert:read"), async (req, res) => {
    res.json({ count: await unreadCount(ctxOf(req)) });
  });
  r.post("/alerts/read-all", requirePermission("alert:read"), async (req, res) => {
    res.json({ updated: await markAllRead(ctxOf(req)) });
  });
  r.post("/alerts/:alertId/read", requirePermission("alert:read"), async (req, res) => {
    await markRead(ctxOf(req), Id.parse(req.params.alertId));
    res.json({ ok: true });
  });

  // --- Audit ---
  r.get("/audit", requirePermission("audit:read"), async (req, res) => {
    res.json(await listAudit(ctxOf(req)));
  });

  return r;
}
