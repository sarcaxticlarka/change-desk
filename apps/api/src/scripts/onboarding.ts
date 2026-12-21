import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.js";
import { OrgConfigFileSchema, type OrgConfigFile } from "../domain/org-config.js";
import { extractText } from "../modules/documents/text-extractor.js";
import { generateInviteCode } from "../modules/auth/signup.service.js";

export const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..", "..");

export function loadOrgConfig(path: string): OrgConfigFile {
  const raw = JSON.parse(readFileSync(resolve(REPO_ROOT, path), "utf8"));
  return OrgConfigFileSchema.parse(raw);
}

/**
 * Idempotent tenant onboarding from a config file: upserts the organisation,
 * its settings, users and projects. Re-running applies config changes.
 * Existing user passwords are never overwritten.
 */
export async function onboardOrganization(config: OrgConfigFile, defaultPassword: string) {
  const { slug, name, users, projects, ...settings } = config;
  const org = await prisma.organization.upsert({
    where: { slug },
    create: { slug, name, settings: JSON.stringify(settings) },
    update: { name, settings: JSON.stringify(settings) },
  });
  if (!org.inviteCode) {
    org.inviteCode = (await prisma.organization.update({ where: { id: org.id }, data: { inviteCode: generateInviteCode(slug) } })).inviteCode;
  }

  for (const u of users) {
    const existing = await prisma.user.findUnique({ where: { email: u.email } });
    if (existing && existing.orgId !== org.id) throw new Error(`${u.email} already belongs to another organisation`);
    if (existing) {
      await prisma.user.update({ where: { id: existing.id }, data: { name: u.name, role: u.role, department: u.department } });
    } else {
      if (!defaultPassword) throw new Error("SEED_DEFAULT_PASSWORD must be set to create users");
      await prisma.user.create({
        data: { orgId: org.id, email: u.email, name: u.name, role: u.role, department: u.department, passwordHash: await bcrypt.hash(defaultPassword, 12) },
      });
    }
  }

  for (const p of projects) {
    const project = await prisma.project.upsert({
      where: { orgId_code: { orgId: org.id, code: p.code } },
      create: { orgId: org.id, code: p.code, name: p.name, location: p.location, coverImage: p.coverImage },
      update: { name: p.name, location: p.location, coverImage: p.coverImage },
    });
    const hasDocs = await prisma.documentVersion.count({ where: { projectId: project.id } });
    if (hasDocs) continue;
    let version = 0;
    for (const doc of p.seedDocuments) {
      const uploader = await prisma.user.findFirstOrThrow({ where: { email: doc.uploadedBy, orgId: org.id } });
      const buffer = readFileSync(resolve(REPO_ROOT, doc.file));
      const fileName = doc.file.split("/").pop()!;
      const { text, mimeType } = await extractText(fileName, buffer);
      await prisma.documentVersion.create({
        data: {
          orgId: org.id,
          projectId: project.id,
          versionNumber: ++version,
          fileName,
          mimeType,
          sizeBytes: buffer.length,
          content: text,
          contentHash: createHash("sha256").update(text).digest("hex"),
          uploadedById: uploader.id,
        },
      });
    }
  }
  return org;
}
