// Copies the canonical schema (+ the matching migrations) into prisma/active/
// for the provider in DB_PROVIDER. Keeps one data model for SQLite and Postgres.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

try { process.loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), "..", ".env")); } catch {}

const provider = process.env.DB_PROVIDER ?? "sqlite";
if (!["sqlite", "postgresql"].includes(provider)) {
  console.error(`DB_PROVIDER must be sqlite or postgresql, got "${provider}"`);
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "prisma");
const active = join(root, "active");
rmSync(active, { recursive: true, force: true });
mkdirSync(active, { recursive: true });

const schema = readFileSync(join(root, "schema.prisma"), "utf8").replace(
  /provider = "postgresql"/,
  `provider = "${provider}"`,
);
writeFileSync(join(active, "schema.prisma"), `// GENERATED from ../schema.prisma — do not edit\n${schema}`);

const migrations = join(root, "migrations", provider);
if (existsSync(migrations)) cpSync(migrations, join(active, "migrations"), { recursive: true });
console.log(`Prepared prisma/active for ${provider}`);
