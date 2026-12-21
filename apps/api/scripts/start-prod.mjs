// Production entrypoint: apply migrations, optionally seed, then start the server.
// SEED_ON_BOOT=true runs the idempotent seed (adds missing orgs/users/projects, never resets data),
// which is how a host without shell access (e.g. Render free plan) gets its demo accounts.
import { execFileSync } from "node:child_process";

const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });

run("node", ["scripts/prepare-schema.mjs"]);
run("npx", ["prisma", "migrate", "deploy", "--schema", "prisma/active/schema.prisma"]);
if (process.env.SEED_ON_BOOT === "true") run("node", ["dist/scripts/seed.js"]);
await import("../dist/server.js");
