import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { prisma } from "../src/lib/prisma.js";
import { FakeAi, alphaWithPendingChange, buildApp, login, projectOf, resetAndSeed, V1 } from "./helpers.js";

/**
 * Access control is enforced by the API, not the UI. These tests call the API
 * directly, exactly as an attacker with a valid account would.
 */
describe("access control", () => {
  const { app, drain } = buildApp(new FakeAi([]));
  let alphaProjectId: string;
  let alphaComparisonId: string;
  let alphaChangeId: string;

  beforeAll(async () => {
    await resetAndSeed();
    const setup = await alphaWithPendingChange(app, drain);
    alphaProjectId = setup.project.id;
    alphaComparisonId = setup.comparisonId;
    alphaChangeId = setup.change.id;
  });

  it("rejects unauthenticated requests", async () => {
    await request(app).get("/api/projects").expect(401);
    await request(app).get(`/api/projects/${alphaProjectId}`).expect(401);
  });

  it("rejects a forged/invalid session cookie", async () => {
    await request(app).get("/api/projects").set("Cookie", "pcd_session=not-a-real-token").expect(401);
  });

  describe("Beta Reviewer cannot reach Alpha data (tenant isolation)", () => {
    it("project list only contains Beta projects", async () => {
      const beta = await login(app, "reviewer@beta.example");
      const res = await beta.get("/api/projects").expect(200);
      const betaProject = await projectOf("beta");
      expect(res.body.map((p: { id: string }) => p.id)).toEqual([betaProject.id]);
    });

    it.each([
      ["project", () => `/api/projects/${alphaProjectId}`],
      ["versions", () => `/api/projects/${alphaProjectId}/versions`],
      ["comparisons", () => `/api/projects/${alphaProjectId}/comparisons`],
      ["comparison", () => `/api/comparisons/${alphaComparisonId}`],
      ["change", () => `/api/changes/${alphaChangeId}`],
    ])("direct URL to Alpha %s → 404", async (_name, url) => {
      const beta = await login(app, "reviewer@beta.example");
      await beta.get(url()).expect(404);
    });

    it("cannot approve an Alpha change even though Beta Reviewer has the approve permission", async () => {
      const beta = await login(app, "reviewer@beta.example");
      await beta.post(`/api/changes/${alphaChangeId}/decision`).send({ decision: "APPROVED" }).expect(404);
      const change = await prisma.changeItem.findUniqueOrThrow({ where: { id: alphaChangeId } });
      expect(change.status).toBe("PENDING");
    });

    it("cannot see Alpha changes through list filters", async () => {
      const beta = await login(app, "reviewer@beta.example");
      const res = await beta.get(`/api/changes?projectId=${alphaProjectId}`).expect(200);
      expect(res.body).toEqual([]);
    });
  });

  describe("role permissions inside Alpha", () => {
    it("Marketing cannot approve (403) and the attempt is audited", async () => {
      const marketing = await login(app, "marketing@alpha.example");
      await marketing.post(`/api/changes/${alphaChangeId}/decision`).send({ decision: "APPROVED" }).expect(403);
      const denied = await prisma.auditLog.findFirst({ where: { action: "access.denied" }, orderBy: { createdAt: "desc" } });
      expect(denied?.entityId).toContain("/decision");
    });

    it("Designer cannot approve (403)", async () => {
      const designer = await login(app, "designer@alpha.example");
      await designer.post(`/api/changes/${alphaChangeId}/decision`).send({ decision: "APPROVED" }).expect(403);
    });

    it("Marketing cannot see pending changes or upload documents", async () => {
      const marketing = await login(app, "marketing@alpha.example");
      await marketing.get("/api/changes?status=PENDING").expect(403);
      const all = await marketing.get("/api/changes").expect(200);
      expect(all.body.every((c: { status: string }) => c.status === "APPROVED")).toBe(true);
      await marketing.post(`/api/projects/${alphaProjectId}/versions`).attach("file", Buffer.from(V1 + " x"), "v3.txt").expect(403);
    });

    it("Marketing never receives raw document text (it contains unapproved values)", async () => {
      const marketing = await login(app, "marketing@alpha.example");
      const res = await marketing.get(`/api/comparisons/${alphaComparisonId}`).expect(200);
      expect(res.body.changes).toHaveLength(0);
      expect(res.body.baseVersion.content).toBe("");
      expect(res.body.targetVersion.content).toBe("");
      const reviewer = await login(app, "reviewer@alpha.example");
      const full = await reviewer.get(`/api/comparisons/${alphaComparisonId}`).expect(200);
      expect(full.body.targetVersion.content).toContain("terracotta");
    });

    it("Reviewer cannot upload documents", async () => {
      const reviewer = await login(app, "reviewer@alpha.example");
      await reviewer.post(`/api/projects/${alphaProjectId}/versions`).attach("file", Buffer.from(V1 + " y"), "v3.txt").expect(403);
    });
  });
});

describe("sessions", () => {
  const { app } = buildApp(new FakeAi([]));
  beforeAll(async () => {
    await resetAndSeed();
  });

  it("logout revokes the session on the server, so a copied cookie stops working", async () => {
    const agent = await login(app, "designer@alpha.example");
    await agent.get("/api/auth/me").expect(200);
    const row = await prisma.session.findFirstOrThrow({ where: { user: { email: "designer@alpha.example" } }, orderBy: { createdAt: "desc" } });
    await agent.post("/api/auth/logout").expect(200);
    await agent.get("/api/auth/me").expect(401);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: row.id } })).revokedAt).not.toBeNull();
    // Replay the old token directly.
    const jwt = await import("jsonwebtoken");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: row.userId } });
    const token = jwt.default.sign({ org: user.orgId }, process.env.JWT_SECRET!, { subject: row.userId, jwtid: row.id, algorithm: "HS256", expiresIn: "1h" });
    await request(app).get("/api/auth/me").set("Cookie", `pcd_session=${token}`).expect(401);
  });

  it("a validly signed token without a session row is rejected", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "reviewer@alpha.example" } });
    const jwt = await import("jsonwebtoken");
    const token = jwt.default.sign({ org: user.orgId }, process.env.JWT_SECRET!, { subject: user.id, jwtid: "not-a-session", algorithm: "HS256", expiresIn: "1h" });
    await request(app).get("/api/projects").set("Cookie", `pcd_session=${token}`).expect(401);
  });
});
