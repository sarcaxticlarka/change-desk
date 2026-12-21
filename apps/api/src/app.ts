import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pinoHttp } from "pino-http";
import { env, isProd } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { apiRouter } from "./modules/routes.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { backgroundScheduler, type ComparisonDeps } from "./modules/comparisons/comparisons.service.js";
import { createAiProvider } from "./ai/index.js";

/** Composition root. Dependencies are injectable so tests can swap the AI provider. */
export function createApp(overrides: Partial<ComparisonDeps> = {}) {
  const deps: ComparisonDeps = { ai: overrides.ai ?? createAiProvider(), schedule: overrides.schedule ?? backgroundScheduler };
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind a cloud load balancer: real client IP for rate limits/audit
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "default-src": ["'self'"],
          "img-src": ["'self'", "data:", "https://images.unsplash.com"],
          "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          "font-src": ["'self'", "https://fonts.gstatic.com"],
          "connect-src": ["'self'"],
        },
      },
    }),
  );
  app.use((req, res, next) => {
    const id = (req.headers["x-request-id"] as string) || randomUUID();
    res.setHeader("x-request-id", id);
    next();
  });
  if (env.NODE_ENV !== "test") app.use(
      pinoHttp({
        logger,
        autoLogging: { ignore: (req) => req.url === "/api/health" },
        serializers: {
          req: (req) => ({ id: req.id, method: req.method, url: req.url }),
          res: (res) => ({ statusCode: res.statusCode }),
        },
      }),
    );

  // CORS for the Vite dev server only. In production the web app is same-origin.
  const allowed = new Set(env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean));
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowed.has(origin) && !isProd) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      if (req.method === "OPTIONS") return res.sendStatus(204);
    }
    next();
  });

  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/api/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ok", db: "ok", ai: deps.ai.configured ? "configured" : "not_configured" });
    } catch {
      res.status(503).json({ status: "degraded", db: "down" });
    }
  });
  app.use("/api/auth", authRouter);
  app.use("/api", apiRouter(deps));
  app.use("/api", notFoundHandler);

  // Production: serve the built React app from the same origin.
  const webDist = env.WEB_DIST_DIR ?? join(process.cwd(), "..", "web", "dist");
  if (existsSync(webDist)) {
    app.use(express.static(webDist, { index: false, maxAge: "1h" }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(webDist, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
