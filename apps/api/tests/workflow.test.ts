import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { AiError } from "../src/ai/types.js";
import { FakeAi, alphaWithPendingChange, buildApp, login, projectOf, resetAndSeed, V1, V2 } from "./helpers.js";

describe("upload → AI comparison → review → alerts", () => {
  beforeEach(resetAndSeed);

  it("keeps every version, approves a change, updates current values and alerts Marketing", async () => {
    const { app, drain } = buildApp(new FakeAi([]));
    const { designer, project, change } = await alphaWithPendingChange(app, drain);

    const versions = await designer.get(`/api/projects/${project.id}/versions`).expect(200);
    expect(versions.body.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([2, 1]);
    expect(change).toMatchObject({ status: "PENDING", verification: "VERIFIED" });

    // Pending changes are NOT current and NOT in the Marketing feed yet.
    const marketing = await login(app, "marketing@alpha.example");
    expect((await marketing.get("/api/changes").expect(200)).body).toHaveLength(0);
    expect((await marketing.get(`/api/projects/${project.id}`).expect(200)).body.currentFacts).toHaveLength(0);

    const reviewer = await login(app, "reviewer@alpha.example");
    const decided = await reviewer.post(`/api/changes/${change.id}/decision`).send({ decision: "APPROVED", comment: "Matches the revised brief" }).expect(200);
    expect(decided.body.status).toBe("APPROVED");
    expect(decided.body.decisions[0]).toMatchObject({ decision: "APPROVED", comment: "Matches the revised brief" });

    const feed = await marketing.get("/api/changes").expect(200);
    expect(feed.body.map((c: { id: string }) => c.id)).toEqual([change.id]);
    const detail = await marketing.get(`/api/projects/${project.id}`).expect(200);
    expect(detail.body.currentFacts).toEqual([expect.objectContaining({ field: "Entrance facade", value: "terracotta" })]);

    const alerts = await marketing.get("/api/alerts").expect(200);
    expect(alerts.body).toHaveLength(1);
    expect(alerts.body[0]).toMatchObject({ department: "MARKETING", inferred: true, read: false });
  });

  it("a change can only be decided once (no double approval)", async () => {
    const { app, drain } = buildApp(new FakeAi([]));
    const { change } = await alphaWithPendingChange(app, drain);
    const reviewer = await login(app, "reviewer@alpha.example");
    const [a, b] = await Promise.all([
      reviewer.post(`/api/changes/${change.id}/decision`).send({ decision: "APPROVED" }),
      reviewer.post(`/api/changes/${change.id}/decision`).send({ decision: "REJECTED", comment: "no" }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await prisma.reviewDecision.count({ where: { changeItemId: change.id } })).toBe(1);
  });

  it("rejecting requires a comment (org approval setting)", async () => {
    const { app, drain } = buildApp(new FakeAi([]));
    const { change } = await alphaWithPendingChange(app, drain);
    const reviewer = await login(app, "reviewer@alpha.example");
    await reviewer.post(`/api/changes/${change.id}/decision`).send({ decision: "REJECTED" }).expect(400);
    await reviewer.post(`/api/changes/${change.id}/decision`).send({ decision: "REJECTED", comment: "Not in scope" }).expect(200);
    expect(await prisma.alert.count()).toBe(0); // rejected changes never alert
  });

  it("AI timeout keeps the comparison FAILED-but-retryable, and retry succeeds", async () => {
    const ai = new FakeAi([new AiError("AI_TIMEOUT", "The AI provider did not respond within 30s")]);
    const { app, drain } = buildApp(ai);
    const designer = await login(app, "designer@alpha.example");
    const project = await projectOf("alpha");
    await designer.post(`/api/projects/${project.id}/versions`).attach("file", Buffer.from(V1), "v1.txt").expect(201);
    await designer.post(`/api/projects/${project.id}/versions`).attach("file", Buffer.from(V2), "v2.txt").expect(201);

    const started = await designer.post(`/api/projects/${project.id}/comparisons`).send({}).expect(202);
    await drain();
    const failed = await designer.get(`/api/comparisons/${started.body.id}`).expect(200);
    expect(failed.body).toMatchObject({ status: "FAILED", errorCode: "AI_TIMEOUT" });

    await designer.post(`/api/comparisons/${started.body.id}/retry`).expect(202);
    await drain();
    const done = await designer.get(`/api/comparisons/${started.body.id}`).expect(200);
    expect(done.body.status).toBe("COMPLETED");
    expect(done.body.attempts).toBe(2);
    expect(done.body.changes).toHaveLength(1);
  });

  it("malformed AI output fails safely without creating changes", async () => {
    const { app, drain } = buildApp(new FakeAi(["I think the facade changed?"]));
    const designer = await login(app, "designer@alpha.example");
    const project = await projectOf("alpha");
    await designer.post(`/api/projects/${project.id}/versions`).attach("file", Buffer.from(V1), "v1.txt").expect(201);
    await designer.post(`/api/projects/${project.id}/versions`).attach("file", Buffer.from(V2), "v2.txt").expect(201);
    const started = await designer.post(`/api/projects/${project.id}/comparisons`).send({}).expect(202);
    await drain();
    const c = await prisma.comparison.findUniqueOrThrow({ where: { id: started.body.id }, include: { changes: true } });
    expect(c.status).toBe("FAILED");
    expect(c.errorCode).toBe("AI_INVALID_RESPONSE");
    expect(c.changes).toHaveLength(0);
  });

  it("rejects invalid, empty and duplicate uploads without crashing", async () => {
    const { app } = buildApp(new FakeAi([]));
    const designer = await login(app, "designer@alpha.example");
    const project = await projectOf("alpha");
    const url = `/api/projects/${project.id}/versions`;
    await designer.post(url).attach("file", Buffer.from("\x89PNG\r\n\x1a\n\x00\x00binary"), "image.txt").expect(400);
    await designer.post(url).attach("file", Buffer.from("%PDF-1.4 broken"), "brief.pdf").expect(400);
    await designer.post(url).attach("file", Buffer.from("hello"), "brief.docx").expect(400);
    await designer.post(url).expect(400);
    await designer.post(url).attach("file", Buffer.from(V1), "v1.txt").expect(201);
    await designer.post(url).attach("file", Buffer.from(V1), "v1-again.txt").expect(409);
    expect(await prisma.documentVersion.count()).toBe(1);
  });
});
