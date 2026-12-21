/** Seeds every organisation in config/organizations (idempotent). */
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { REPO_ROOT, loadOrgConfig, onboardOrganization } from "./onboarding.js";

if (!env.SEED_DEFAULT_PASSWORD || env.SEED_DEFAULT_PASSWORD.length < 8) {
  console.error("Set SEED_DEFAULT_PASSWORD (min 8 chars) in apps/api/.env before seeding.");
  process.exit(1);
}

const dir = resolve(REPO_ROOT, "config", "organizations");
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
try {
  for (const f of files) {
    const org = await onboardOrganization(loadOrgConfig(`config/organizations/${f}`), env.SEED_DEFAULT_PASSWORD);
    console.log(`✔ seeded ${org.name} — invite code ${org.inviteCode}`);
  }
  console.log("Demo accounts use the password in SEED_DEFAULT_PASSWORD.");
} finally {
  await prisma.$disconnect();
}
