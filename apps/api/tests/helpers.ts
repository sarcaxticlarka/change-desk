import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { AiError, type AiProvider, type ChatCompletionResult } from "../src/ai/types.js";
import { loadOrgConfig, onboardOrganization } from "../src/scripts/onboarding.js";

export const PASSWORD = "TestPassw0rd!";

export const V1 = "Project: Cedar Heights (fictional). Entrance facade: limestone. Clubhouse area: 1,200 sqm. Sales gallery opening: 15 March 2027. Apartment mix: 2 and 3 BHK.";
export const V2 = "Project: Cedar Heights (fictional). Entrance facade: terracotta. Clubhouse area: 1,350 sqm. Sales gallery opening: 22 March 2027. Apartment mix: 2 and 3 BHK.";

export const GOOD_AI_RESPONSE = JSON.stringify({
  changes: [
    {
      field: "Entrance facade",
      oldValue: "limestone",
      newValue: "terracotta",
      evidenceOld: "Entrance facade: limestone.",
      evidenceNew: "Entrance facade: terracotta.",
      impacts: [
        { department: "DESIGN", inferred: false, reason: "Material specification changed" },
        { department: "MARKETING", inferred: true, reason: "Renders and brochure show the facade" },
      ],
      suggestedAction: "Update facade renders and brochure copy.",
      confidence: "HIGH",
    },
  ],
});

/** Scriptable fake: each call pops the next behaviour. */
export class FakeAi implements AiProvider {
  configured = true;
  calls = 0;
  constructor(public script: Array<string | AiError>) {}
  async completeJson(): Promise<ChatCompletionResult> {
    this.calls++;
    const next = this.script.shift() ?? GOOD_AI_RESPONSE;
    if (next instanceof AiError) throw next;
    return { content: next, model: "fake-model", promptTokens: 100, completionTokens: 50, latencyMs: 5 };
  }
}

/** Runs background jobs in-process and lets a test await them. */
export function inlineScheduler() {
  const running: Promise<void>[] = [];
  return {
    schedule: (job: () => Promise<void>) => void running.push(job()),
    drain: async () => {
      while (running.length) await running.shift();
    },
  };
}

export async function resetAndSeed() {
  // Delete children before parents.
  await prisma.alertRead.deleteMany();
  await prisma.alert.deleteMany();
  await prisma.projectFact.deleteMany();
  await prisma.reviewDecision.deleteMany();
  await prisma.changeItem.deleteMany();
  await prisma.comparison.deleteMany();
  await prisma.documentVersion.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.project.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();
  await prisma.organization.deleteMany();
  for (const slug of ["alpha", "beta"]) {
    const cfg = loadOrgConfig(`config/organizations/${slug}.json`);
    cfg.projects.forEach((p) => (p.seedDocuments = []));
    await onboardOrganization(cfg, PASSWORD);
  }
}

export async function login(app: Express, email: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
  return agent;
}

export async function projectOf(slug: string) {
  return prisma.project.findFirstOrThrow({ where: { org: { slug } } });
}

export function buildApp(ai: AiProvider) {
  const sched = inlineScheduler();
  return { app: createApp({ ai, schedule: sched.schedule }), drain: sched.drain };
}

/** Uploads v1 + v2 as Alpha Designer and runs a comparison to completion. */
export async function alphaWithPendingChange(app: Express, drain: () => Promise<void>) {
  const designer = await login(app, "designer@alpha.example");
  const project = await projectOf("alpha");
  await designer.post(`/api/projects/${project.id}/versions`).attach("file", Buffer.from(V1), "v1.txt").expect(201);
  await designer.post(`/api/projects/${project.id}/versions`).attach("file", Buffer.from(V2), "v2.txt").expect(201);
  const cmp = await designer.post(`/api/projects/${project.id}/comparisons`).send({}).expect(202);
  await drain();
  const change = await prisma.changeItem.findFirstOrThrow({ where: { comparisonId: cmp.body.id } });
  return { designer, project, comparisonId: cmp.body.id as string, change };
}
