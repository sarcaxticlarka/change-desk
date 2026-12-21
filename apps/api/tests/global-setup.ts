import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

/** Fresh, isolated SQLite database for every test run (never touches dev.db). */
export default function setup() {
  const env = { ...process.env, DB_PROVIDER: "sqlite", DATABASE_URL: "file:../test.db" };
  rmSync(join(import.meta.dirname, "..", "prisma", "test.db"), { force: true });
  execFileSync("node", ["scripts/prepare-schema.mjs"], { env, stdio: "ignore" });
  execFileSync("npx", ["prisma", "migrate", "deploy", "--schema", "prisma/active/schema.prisma"], { env, stdio: "ignore" });
}
