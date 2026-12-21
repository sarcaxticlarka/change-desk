import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { badRequest, conflict, notFound } from "../../lib/errors.js";
import { DEFAULT_DEPARTMENT } from "../../domain/rbac.js";
import { OrgSettingsSchema, readSettings } from "../../domain/org-config.js";
import { audit } from "../audit/audit.service.js";

/** Unambiguous alphabet (no 0/O/1/I) — easy to read out on a call. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generateInviteCode(prefix: string) {
  const bytes = randomBytes(8);
  const body = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${prefix.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase() || "ORG"}-${body.slice(0, 4)}-${body.slice(4)}`;
}

const Password = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(200)
  .regex(/[A-Za-z]/, "Password needs a letter")
  .regex(/[0-9]/, "Password needs a number");

const Person = {
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200),
  password: Password,
};

export const SignupBody = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("join"),
    inviteCode: z.string().trim().toUpperCase().min(6).max(40),
    role: z.enum(["DESIGNER", "REVIEWER", "MARKETING", "SALES"]),
    ...Person,
  }),
  z.object({
    mode: z.literal("create"),
    orgName: z.string().trim().min(2, "Enter an organisation name").max(80),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#3983F7"),
    ...Person,
  }),
]);
export type SignupInput = z.infer<typeof SignupBody>;

async function findOrgByInvite(code: string) {
  const org = await prisma.organization.findUnique({ where: { inviteCode: code.trim().toUpperCase() } });
  if (!org) throw notFound("Invite code");
  return org;
}

/** Public preview so the signup page can say "You're joining Alpha Developments". */
export async function previewInvite(code: string) {
  const org = await findOrgByInvite(code);
  const s = readSettings(org.settings);
  return { name: org.name, branding: s.branding, roles: s.signup.selfServiceRoles };
}

/**
 * Self-service registration.
 *  - join:   needs the org's invite code; the person picks a role from the org's
 *            `signup.selfServiceRoles` (ADMIN is never self-service).
 *  - create: makes a brand-new, isolated organisation; the creator is its ADMIN.
 */
export async function signup(input: SignupInput, ip?: string) {
  if (await prisma.user.findUnique({ where: { email: input.email } })) {
    throw conflict("An account with this email already exists. Sign in instead.");
  }
  const passwordHash = await bcrypt.hash(input.password, 12);

  if (input.mode === "join") {
    const org = await findOrgByInvite(input.inviteCode);
    const settings = readSettings(org.settings);
    if (!settings.signup.selfServiceRoles.includes(input.role)) {
      throw badRequest(`${org.name} does not allow self-registration as ${input.role.toLowerCase()}. Ask an admin to add you.`);
    }
    const user = await createUser({ orgId: org.id, name: input.name, email: input.email, passwordHash, role: input.role });
    await audit({ orgId: org.id, userId: user.id, ip }, "auth.signup", { entityType: "User", entityId: user.id, metadata: { mode: "join", role: input.role } });
    return user;
  }

  const base = input.orgName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28) || "org";
  const slug = `${base}-${randomBytes(3).toString("hex")}`;
  const settings = OrgSettingsSchema.parse({
    branding: { displayName: input.orgName, logoText: input.orgName.trim()[0]!.toUpperCase(), accentColor: input.accentColor },
    departments: ["DESIGN", "MARKETING", "SALES"],
    // A brand-new workspace starts with one person, so they may approve their own runs until teammates join.
    approval: { allowSelfApproval: true },
    ai: { dailyComparisonLimit: 20 },
    signup: {},
  });

  const user = await prisma.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: { slug, name: input.orgName, settings: JSON.stringify(settings), inviteCode: generateInviteCode(base) },
    });
    await tx.project.create({
      data: {
        orgId: org.id,
        code: "PRJ-1",
        name: "Sample project",
        location: "Upload two versions of a brief to try the AI review",
        coverImage: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=1200&q=80",
      },
    });
    return tx.user.create({
      data: { orgId: org.id, name: input.name, email: input.email, passwordHash, role: "ADMIN", department: "DESIGN" },
    });
  });
  await audit({ orgId: user.orgId, userId: user.id, ip }, "auth.signup", { entityType: "Organization", entityId: user.orgId, metadata: { mode: "create" } });
  return user;
}

async function createUser(data: { orgId: string; name: string; email: string; passwordHash: string; role: keyof typeof DEFAULT_DEPARTMENT }) {
  try {
    return await prisma.user.create({ data: { ...data, department: DEFAULT_DEPARTMENT[data.role] } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw conflict("An account with this email already exists.");
    throw err;
  }
}
