import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

const run = (args: string[], env: NodeJS.ProcessEnv) => execFileSync(args[0], args.slice(1), { env, stdio: "ignore" });

/**
 * Fresh, isolated SQLite database for every test run (never touches the dev database).
 * The Prisma client is provider-specific, so it is generated for SQLite here and, in the
 * teardown, regenerated for whatever apps/api/.env uses (e.g. PostgreSQL on Neon).
 */
export default function setup() {
  const env = { ...process.env, DB_PROVIDER: "sqlite", DATABASE_URL: "file:../test.db" };
  rmSync(join(import.meta.dirname, "..", "prisma", "test.db"), { force: true });
  run(["node", "scripts/prepare-schema.mjs"], env);
  run(["npx", "prisma", "generate", "--schema", "prisma/active/schema.prisma"], env);
  run(["npx", "prisma", "migrate", "deploy", "--schema", "prisma/active/schema.prisma"], env);

  return function teardown() {
    // Drop the test overrides so prepare-schema reads DB_PROVIDER from .env again.
    const devEnv = { ...process.env };
    delete devEnv.DB_PROVIDER;
    delete devEnv.DATABASE_URL;
    run(["node", "scripts/prepare-schema.mjs"], devEnv);
    run(["npx", "prisma", "generate", "--schema", "prisma/active/schema.prisma"], devEnv);
  };
}
