// Regenerates the initial SQL migration for both providers from schema.prisma,
// without needing a running database. Run after changing the data model:
//   npm run db:migrations -w apps/api
// For later, incremental changes use `prisma migrate dev` against a real database.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "prisma");
const name = "20261221000000_init";

for (const provider of ["postgresql", "sqlite"]) {
  const tmp = join(root, `.tmp.${provider}.prisma`);
  writeFileSync(tmp, readFileSync(join(root, "schema.prisma"), "utf8").replace(/provider = "postgresql"/, `provider = "${provider}"`));
  const sql = execFileSync("npx", ["prisma", "migrate", "diff", "--from-empty", "--to-schema-datamodel", tmp, "--script"], { encoding: "utf8" });
  const dir = join(root, "migrations", provider, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "migration.sql"), sql);
  writeFileSync(join(root, "migrations", provider, "migration_lock.toml"), `provider = "${provider}"\n`);
  execFileSync("rm", [tmp]);
  console.log(`wrote migrations/${provider}/${name}`);
}
