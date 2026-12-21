import { z } from "zod";
import { DEPARTMENTS, ROLES } from "./rbac.js";

/**
 * Tenant configuration. Lives in config/organizations/<slug>.json and is stored
 * on Organization.settings. Adding a tenant = one new file, zero code changes.
 */
export const OrgSettingsSchema = z.object({
  branding: z.object({
    displayName: z.string().min(1).max(80),
    logoText: z.string().min(1).max(2),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "accentColor must be #RRGGBB"),
    heroImage: z.string().url().optional(),
  }),
  departments: z.array(z.enum(DEPARTMENTS)).min(1),
  approval: z.object({
    requireCommentOnReject: z.boolean().default(true),
    requireCommentOnApprove: z.boolean().default(false),
    requireCommentForUnverified: z.boolean().default(true),
    allowSelfApproval: z.boolean().default(false),
  }),
  ai: z.object({
    dailyComparisonLimit: z.number().int().positive().max(10000).default(50),
  }),
  /** Roles a person may pick for themselves when joining with the invite code. ADMIN is never self-service. */
  signup: z
    .object({
      selfServiceRoles: z.array(z.enum(["DESIGNER", "REVIEWER", "MARKETING", "SALES"])).default(["DESIGNER", "REVIEWER", "MARKETING", "SALES"]),
    })
    .default({}),
});
export type OrgSettings = z.infer<typeof OrgSettingsSchema>;

export const OrgConfigFileSchema = OrgSettingsSchema.extend({
  slug: z.string().regex(/^[a-z0-9-]{2,40}$/),
  name: z.string().min(1).max(120),
  users: z
    .array(
      z.object({
        email: z.string().email().toLowerCase(),
        name: z.string().min(1).max(80),
        role: z.enum(ROLES),
        department: z.enum(DEPARTMENTS),
      }),
    )
    .default([]),
  projects: z
    .array(
      z.object({
        code: z.string().min(1).max(20),
        name: z.string().min(1).max(120),
        location: z.string().max(120).optional(),
        coverImage: z.string().url().optional(),
        seedDocuments: z.array(z.object({ file: z.string(), uploadedBy: z.string().email() })).default([]),
      }),
    )
    .default([]),
});
export type OrgConfigFile = z.infer<typeof OrgConfigFileSchema>;

export const DEFAULT_SETTINGS: OrgSettings = OrgSettingsSchema.parse({
  branding: { displayName: "Organisation", logoText: "O", accentColor: "#3D5AFE" },
  departments: ["DESIGN", "MARKETING", "SALES"],
  approval: {},
  ai: {},
  signup: {},
});

/** Tolerant reader: a corrupted settings column falls back to safe defaults. */
export function readSettings(raw: string): OrgSettings {
  try {
    const parsed = OrgSettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}
