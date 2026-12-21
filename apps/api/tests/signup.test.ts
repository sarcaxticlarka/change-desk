import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { prisma } from "../src/lib/prisma.js";
import { FakeAi, buildApp, projectOf, resetAndSeed } from "./helpers.js";

describe("self-service signup", () => {
  const { app } = buildApp(new FakeAi([]));
  let alphaCode: string;
  const strong = "Str0ngPassword";

  beforeAll(async () => {
    await resetAndSeed();
    alphaCode = (await prisma.organization.findUniqueOrThrow({ where: { slug: "alpha" } })).inviteCode!;
  });

  it("previews an invite code without exposing anything sensitive", async () => {
    const res = await request(app).get(`/api/auth/invite/${alphaCode}`).expect(200);
    expect(res.body).toMatchObject({ name: "Alpha Developments", roles: expect.arrayContaining(["DESIGNER", "MARKETING"]) });
    expect(res.body).not.toHaveProperty("id");
    await request(app).get("/api/auth/invite/NOPE-0000-0000").expect(404);
  });

  it("joins an organisation with the chosen role and lands in that org only", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/signup").send({ mode: "join", inviteCode: alphaCode.toLowerCase(), role: "SALES", name: "Sam Sales", email: "sam@alpha.example", password: strong }).expect(201);
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body.user).toMatchObject({ role: "SALES", department: "SALES" });
    expect(me.body.org.slug).toBe("alpha");
    // Sales cannot approve, whatever they picked on the form.
    await agent.post("/api/changes/anything/decision").send({ decision: "APPROVED" }).expect(403);
  });

  it("never allows ADMIN through self-service, and rejects bad codes, weak passwords and duplicates", async () => {
    const base = { mode: "join", inviteCode: alphaCode, name: "Eve", password: strong };
    await request(app).post("/api/auth/signup").send({ ...base, role: "ADMIN", email: "eve@x.example" }).expect(400);
    await request(app).post("/api/auth/signup").send({ ...base, inviteCode: "WRONG-CODE-1", role: "DESIGNER", email: "eve@x.example" }).expect(404);
    await request(app).post("/api/auth/signup").send({ ...base, role: "DESIGNER", email: "eve@x.example", password: "short" }).expect(400);
    await request(app).post("/api/auth/signup").send({ ...base, role: "DESIGNER", email: "designer@alpha.example" }).expect(409);
  });

  it("creating a workspace makes an isolated org with the creator as ADMIN", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/signup").send({ mode: "create", orgName: "Gamma Homes", accentColor: "#E8590C", name: "Gia Owner", email: "gia@gamma.example", password: strong }).expect(201);
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body.user.role).toBe("ADMIN");
    expect(me.body.org.branding).toMatchObject({ displayName: "Gamma Homes", accentColor: "#E8590C" });

    const projects = await agent.get("/api/projects").expect(200);
    expect(projects.body).toHaveLength(1);
    const alpha = await projectOf("alpha");
    await agent.get(`/api/projects/${alpha.id}`).expect(404);

    const settings = await agent.get("/api/org/settings").expect(200);
    expect(settings.body.inviteCode).toMatch(/^GAMMA/);
  });
});
