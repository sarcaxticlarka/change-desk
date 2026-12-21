import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env, isProd } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { forbidden, unauthorized } from "../lib/errors.js";
import { can, type Permission, type Role, type Department } from "../domain/rbac.js";
import type { RequestContext } from "../domain/context.js";
import { audit } from "../modules/audit/audit.service.js";

export const SESSION_COOKIE = "pcd_session";

declare module "express-serve-static-core" {
  interface Request {
    ctx?: RequestContext;
  }
}

interface SessionClaims {
  sub: string;
  org: string;
  jti: string;
}

export async function issueSession(res: Response, userId: string, orgId: string) {
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600 * 1000);
  const session = await prisma.session.create({ data: { userId, expiresAt } });
  const token = jwt.sign({ org: orgId }, env.JWT_SECRET, {
    subject: userId,
    jwtid: session.id,
    algorithm: "HS256",
    expiresIn: `${env.SESSION_TTL_HOURS}h`,
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, // not readable by JS → XSS cannot steal the session
    secure: isProd, // HTTPS only in production
    sameSite: "strict", // not sent on cross-site requests → CSRF protection
    maxAge: env.SESSION_TTL_HOURS * 3600 * 1000,
    path: "/",
  });
}

/** Revokes the server-side session (if the cookie is valid) and clears the cookie. */
export async function endSession(req: Request, res: Response) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    try {
      const claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] }) as SessionClaims;
      if (claims.jti) await prisma.session.updateMany({ where: { id: claims.jti, revokedAt: null }, data: { revokedAt: new Date() } });
    } catch {
      /* invalid or expired token: nothing to revoke */
    }
  }
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

/**
 * Verifies the session cookie and re-loads the user from the database on every
 * request, so a deactivated user or a role change takes effect immediately.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next(unauthorized());

  let claims: SessionClaims;
  try {
    claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] }) as SessionClaims;
  } catch {
    return next(unauthorized("Session expired or invalid"));
  }

  const session = claims.jti ? await prisma.session.findUnique({ where: { id: claims.jti }, include: { user: true } }) : null;
  const user = session?.user;
  if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== claims.sub) {
    return next(unauthorized("Session expired or invalid"));
  }
  if (!user || !user.isActive || user.orgId !== claims.org) return next(unauthorized("Session expired or invalid"));

  req.ctx = {
    userId: user.id,
    orgId: user.orgId,
    role: user.role as Role,
    department: user.department as Department,
    name: user.name,
    email: user.email,
    ip: req.ip,
  };
  next();
}

/** Route guard. Denials are written to the audit log. */
export function requirePermission(permission: Permission) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const ctx = req.ctx;
    if (!ctx) return next(unauthorized());
    if (!can(ctx.role, permission)) {
      await audit(ctx, "access.denied", { entityType: "route", entityId: `${req.method} ${req.baseUrl}${req.path}`, metadata: { permission } });
      return next(forbidden());
    }
    next();
  };
}

export function ctxOf(req: Request): RequestContext {
  if (!req.ctx) throw unauthorized();
  return req.ctx;
}
