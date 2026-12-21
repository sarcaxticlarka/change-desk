import { z } from "zod";

/**
 * All configuration comes from environment variables, validated once at boot.
 * A missing or malformed secret stops the process instead of failing later.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z.string().default("http://localhost:5173"),

  DB_PROVIDER: z.enum(["sqlite", "postgresql"]).default("sqlite"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(8),

  AI_API_KEY: z.string().optional().default(""),
  AI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  AI_MODEL: z.string().default("gpt-4o-mini"),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(1),
  AI_MAX_INPUT_CHARS: z.coerce.number().int().positive().default(20000),

  SEED_DEFAULT_PASSWORD: z.string().optional().default(""),
  DEMO_MODE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  /**
   * Lists the seeded test accounts and their shared password on the login page, also in
   * production. Only for demo deployments that hold fictional data — leave unset otherwise.
   */
  PUBLIC_TEST_ACCOUNTS: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  /** Directory of the built web app; served by the API in production. */
  WEB_DIST_DIR: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

function load(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    // Never print values: they may be secrets.
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.DEMO_MODE) {
    throw new Error("DEMO_MODE must be false in production");
  }
  return parsed.data;
}

export const env = load();
export const isProd = env.NODE_ENV === "production";
