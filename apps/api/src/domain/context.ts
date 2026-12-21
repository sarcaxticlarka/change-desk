import type { Role, Department } from "./rbac.js";

/**
 * The authenticated caller. Built ONLY from the verified session token and the
 * database — never from request body, query or headers the client controls.
 * Every service function takes it and scopes every query by `orgId`.
 */
export interface RequestContext {
  userId: string;
  orgId: string;
  role: Role;
  department: Department;
  name: string;
  email: string;
  ip?: string;
}
