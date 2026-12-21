import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadOrgConfig, REPO_ROOT } from "../../scripts/onboarding.js";
import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { unauthorized } from "../../lib/errors.js";
import { authenticate, ctxOf, endSession, issueSession } from "../../middleware/auth.js";
import { permissionsFor } from "../../domain/rbac.js";
import { readSettings } from "../../domain/org-config.js";
import { audit } from "../audit/audit.service.js";
import { env } from "../../config/env.js";
import { previewInvite, signup, SignupBody } from "./signup.service.js";

const LoginBody = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
});

// Equalises timing between "unknown email" and "wrong password".
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", 10);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many login attempts. Try again later." } },
});

export const authRouter = Router();

authRouter.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = LoginBody.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !ok || !user.isActive) {
    await audit({ orgId: user?.orgId, userId: user?.id, ip: req.ip }, "auth.login_failed", { metadata: { email } });
    throw unauthorized("Invalid email or password");
  }

  await issueSession(res, user.id, user.orgId);
  await audit({ orgId: user.orgId, userId: user.id, ip: req.ip }, "auth.login");
  res.json({ ok: true });
});

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many sign-up attempts. Try again later." } },
});

authRouter.post("/signup", signupLimiter, async (req, res) => {
  const user = await signup(SignupBody.parse(req.body), req.ip);
  await issueSession(res, user.id, user.orgId);
  res.status(201).json({ ok: true });
});

/** Lets the signup form show the org name/branding and allowed roles for an invite code. */
authRouter.get("/invite/:code", signupLimiter, async (req, res) => {
  res.json(await previewInvite(z.string().min(6).max(40).parse(req.params.code)));
});

authRouter.post("/logout", async (req, res) => {
  await endSession(req, res);
  res.json({ ok: true });
});

/** Who am I + my organisation's branding/config. Drives the whole UI. */
authRouter.get("/me", authenticate, async (req, res) => {
  const ctx = ctxOf(req);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
  const settings = readSettings(org.settings);
  res.json({
    user: { id: ctx.userId, name: ctx.name, email: ctx.email, role: ctx.role, department: ctx.department },
    permissions: permissionsFor(ctx.role),
    org: { id: org.id, slug: org.slug, name: org.name, branding: settings.branding, departments: settings.departments, approval: settings.approval },
  });
});

/**
 * Lists the seeded test accounts from config/organizations/*.json and the shared seed
 * password so testers can sign in in one click. Self-registered users are never listed.
 *  - DEMO_MODE (local only; refused in production): accounts + password + invite codes.
 *  - PUBLIC_TEST_ACCOUNTS (explicit opt-in for a demo deployment): accounts + password,
 *    but never invite codes, so strangers cannot add themselves to an organisation.
 */
authRouter.get("/demo-accounts", async (_req, res) => {
  if (!env.DEMO_MODE && !env.PUBLIC_TEST_ACCOUNTS) return res.json({ accounts: [], invites: [], password: null });
  const seeded = demoEmails();
  const users = await prisma.user.findMany({
    where: { email: { in: seeded } },
    select: { email: true, name: true, role: true, org: { select: { name: true, slug: true } } },
  });
  users.sort((a, b) => seeded.indexOf(a.email) - seeded.indexOf(b.email));
  const orgs = await prisma.organization.findMany({ where: { slug: { in: [...new Set(users.map((u) => u.org.slug))] } }, select: { name: true, inviteCode: true } });
  res.json({
    accounts: users.map((u) => ({ email: u.email, name: u.name, role: u.role, org: u.org.name })),
    invites: env.DEMO_MODE ? orgs.map((o) => ({ org: o.name, code: o.inviteCode })) : [],
    password: env.SEED_DEFAULT_PASSWORD || null,
  });
});

let demoEmailCache: string[] | null = null;
function demoEmails(): string[] {
  if (!demoEmailCache) {
    const dir = resolve(REPO_ROOT, "config/organizations");
    demoEmailCache = readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .flatMap((f) => loadOrgConfig(`config/organizations/${f}`).users.map((u) => u.email));
  }
  return demoEmailCache;
}
