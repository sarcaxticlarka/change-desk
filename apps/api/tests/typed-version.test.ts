import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { prisma } from "../src/lib/prisma.js";
import { FakeAi, V1, V2, buildApp, login, projectOf, resetAndSeed } from "./helpers.js";

/**
 * "Write or edit" versions: teams without a file can type the brief in the browser.
 * It must follow exactly the same rules as a file upload.
 */
describe("typed versions (no file)", () => {
  const ai = new FakeAi([]);
  const { app, drain } = buildApp(ai);
  let alphaProject: string;

  beforeAll(async () => {
    await resetAndSeed();
    alphaProject = (await projectOf("alpha")).id;
  });

  it("lets a designer create v1 and v2 from typed text, then compare them with AI", async () => {
    const designer = await login(app, "designer@alpha.example");
    const v1 = await designer.post(`/api/projects/${alphaProject}/versions/text`).send({ content: V1 }).expect(201);
    expect(v1.body).toMatchObject({ versionNumber: 1, fileName: "typed-in-browser-v1.txt", mimeType: "text/plain" });
    const v2 = await designer.post(`/api/projects/${alphaProject}/versions/text`).send({ content: `\uFEFF${V2}\r\n` }).expect(201);
    expect(v2.body.versionNumber).toBe(2);

    // Stored text is normalised (BOM / CRLF stripped) and versions are never overwritten.
    const stored = await prisma.documentVersion.findMany({ where: { projectId: alphaProject }, orderBy: { versionNumber: "asc" } });
    expect(stored.map((v) => v.content)).toEqual([V1, V2]);

    const cmp = await designer.post(`/api/projects/${alphaProject}/comparisons`).send({}).expect(202);
    await drain();
    const done = await designer.get(`/api/comparisons/${cmp.body.id}`).expect(200);
    expect(done.body.status).toBe("COMPLETED");
    expect(done.body.changes[0]).toMatchObject({ field: "Entrance facade", status: "PENDING" });

    const audit = await prisma.auditLog.count({ where: { action: "document.typed" } });
    expect(audit).toBe(2);
  });

  it("rejects identical, too-short and oversized text", async () => {
    const designer = await login(app, "designer@alpha.example");
    await designer.post(`/api/projects/${alphaProject}/versions/text`).send({ content: V2 }).expect(409);
    await designer.post(`/api/projects/${alphaProject}/versions/text`).send({ content: "too short" }).expect(400);
    await designer.post(`/api/projects/${alphaProject}/versions/text`).send({ content: "x".repeat(30_001) }).expect(400);
    await designer.post(`/api/projects/${alphaProject}/versions/text`).send({}).expect(400);
  });

  it("is enforced on the server: only uploaders, and only in their own organisation", async () => {
    const body = { content: `${V2} Parking: 120 spaces.` };
    for (const email of ["reviewer@alpha.example", "marketing@alpha.example"]) {
      const agent = await login(app, email);
      await agent.post(`/api/projects/${alphaProject}/versions/text`).send(body).expect(403);
    }
    // A Beta designer cannot write into Alpha's project, and cannot even learn it exists.
    const betaDesigner = await login(app, "designer@beta.example");
    await betaDesigner.post(`/api/projects/${alphaProject}/versions/text`).send(body).expect(404);
    await request(app).post(`/api/projects/${alphaProject}/versions/text`).send(body).expect(401);
  });

  it("never exposes test-account passwords when demo mode is off", async () => {
    const res = await request(app).get("/api/auth/demo-accounts").expect(200);
    expect(res.body).toEqual({ accounts: [], invites: [], password: null });
  });
});
