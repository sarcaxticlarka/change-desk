/**
 * Role-based access control. The single source of truth for "who may do what".
 * Routes declare the permission they need; the server enforces it regardless
 * of what the UI shows or hides.
 */
export const ROLES = ["DESIGNER", "REVIEWER", "MARKETING", "SALES", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const DEPARTMENTS = ["DESIGN", "MARKETING", "SALES", "LEGAL", "CONSTRUCTION"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const PERMISSIONS = [
  "project:read",
  "document:read",
  "document:upload",
  "comparison:run",
  "change:read_pending",
  "change:decide",
  "feed:read",
  "alert:read",
  "alert:read_all",
  "audit:read",
  "org:read_settings",
  "org:invite",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const BASE: Permission[] = ["project:read", "feed:read", "alert:read", "org:read_settings"];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  DESIGNER: new Set([...BASE, "document:read", "document:upload", "comparison:run", "change:read_pending"]),
  REVIEWER: new Set([
    ...BASE,
    "document:read",
    "comparison:run",
    "change:read_pending",
    "change:decide",
    "alert:read_all",
    "audit:read",
    "org:invite",
  ]),
  MARKETING: new Set(BASE),
  SALES: new Set(BASE),
  ADMIN: new Set(PERMISSIONS),
};

export function can(role: string, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role as Role]?.has(permission) ?? false;
}

export function permissionsFor(role: string): Permission[] {
  return [...(ROLE_PERMISSIONS[role as Role] ?? [])];
}

/** Department a self-registered user lands in, by role. */
export const DEFAULT_DEPARTMENT: Record<Role, Department> = {
  DESIGNER: "DESIGN",
  REVIEWER: "DESIGN",
  MARKETING: "MARKETING",
  SALES: "SALES",
  ADMIN: "DESIGN",
};
