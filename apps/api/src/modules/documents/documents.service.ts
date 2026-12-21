import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { conflict, notFound } from "../../lib/errors.js";
import type { RequestContext } from "../../domain/context.js";
import { getProjectOrThrow } from "../projects/projects.service.js";
import { audit } from "../audit/audit.service.js";
import { extractText, normaliseTypedText } from "./text-extractor.js";

const versionSummary = {
  id: true,
  versionNumber: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
  uploadedBy: { select: { id: true, name: true } },
} as const;

export async function listVersions(ctx: RequestContext, projectId: string) {
  await getProjectOrThrow(ctx, projectId);
  return prisma.documentVersion.findMany({
    where: { orgId: ctx.orgId, projectId },
    orderBy: { versionNumber: "desc" },
    select: versionSummary,
  });
}

export async function getVersion(ctx: RequestContext, versionId: string) {
  const v = await prisma.documentVersion.findFirst({
    where: { id: versionId, orgId: ctx.orgId },
    select: { ...versionSummary, content: true, projectId: true },
  });
  if (!v) throw notFound("Document version");
  return v;
}

/** Upload a .txt / text-based .pdf file as the next version. */
export async function uploadVersion(
  ctx: RequestContext,
  projectId: string,
  file: { originalname: string; buffer: Buffer; size: number },
) {
  await getProjectOrThrow(ctx, projectId);
  const { text, mimeType } = await extractText(file.originalname, file.buffer);
  const fileName = file.originalname.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  return saveVersion(ctx, projectId, { text, mimeType, fileName: () => fileName, sizeBytes: file.size, source: "file" });
}

/**
 * Create the next version from text typed or edited in the browser — for teams
 * that don't have a file. Same validation, immutability and audit as an upload.
 */
export async function createTextVersion(ctx: RequestContext, projectId: string, rawText: string) {
  await getProjectOrThrow(ctx, projectId);
  const text = normaliseTypedText(rawText);
  return saveVersion(ctx, projectId, {
    text,
    mimeType: "text/plain",
    fileName: (n) => `typed-in-browser-v${n}.txt`,
    sizeBytes: Buffer.byteLength(text, "utf8"),
    source: "typed",
  });
}

/**
 * Versions are immutable and append-only. The next number is computed inside a
 * transaction and protected by the (projectId, versionNumber) unique index, so
 * two simultaneous saves cannot both become "v2".
 */
async function saveVersion(
  ctx: RequestContext,
  projectId: string,
  doc: { text: string; mimeType: string; fileName: (versionNumber: number) => string; sizeBytes: number; source: "file" | "typed" },
) {
  const contentHash = createHash("sha256").update(doc.text).digest("hex");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const latest = await tx.documentVersion.findFirst({
          where: { orgId: ctx.orgId, projectId },
          orderBy: { versionNumber: "desc" },
          select: { versionNumber: true, contentHash: true },
        });
        if (latest?.contentHash === contentHash) {
          throw conflict(`This text is identical to the current version (v${latest.versionNumber}). Change something first.`);
        }
        const versionNumber = (latest?.versionNumber ?? 0) + 1;
        return tx.documentVersion.create({
          data: {
            orgId: ctx.orgId,
            projectId,
            versionNumber,
            fileName: doc.fileName(versionNumber),
            mimeType: doc.mimeType,
            sizeBytes: doc.sizeBytes,
            content: doc.text,
            contentHash,
            uploadedById: ctx.userId,
          },
          select: versionSummary,
        });
      });
      await audit(ctx, doc.source === "typed" ? "document.typed" : "document.uploaded", {
        entityType: "DocumentVersion",
        entityId: created.id,
        metadata: { projectId, version: created.versionNumber, fileName: created.fileName },
      });
      return created;
    } catch (err) {
      const isRace = err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (!isRace) throw err;
    }
  }
  throw conflict("Another version was saved at the same time. Please try again.");
}
