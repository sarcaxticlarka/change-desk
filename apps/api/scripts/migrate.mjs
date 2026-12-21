// Applies migrations for the active provider (prisma/active).
import { execFileSync } from "node:child_process";

execFileSync("npx", ["prisma", "migrate", "deploy", "--schema", "prisma/active/schema.prisma"], { stdio: "inherit" });
