/**
 * Onboard (or update) one tenant from its config file:
 *   npm run org:onboard -- config/organizations/beta.json
 */
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { loadOrgConfig, onboardOrganization } from "./onboarding.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run org:onboard -- config/organizations/<slug>.json");
  process.exit(1);
}

try {
  const org = await onboardOrganization(loadOrgConfig(file), env.SEED_DEFAULT_PASSWORD);
  const users = await prisma.user.count({ where: { orgId: org.id } });
  const projects = await prisma.project.count({ where: { orgId: org.id } });
  console.log(`✔ ${org.name} (${org.slug}) onboarded — ${users} users, ${projects} projects, invite code ${org.inviteCode}`);
} catch (err) {
  console.error("✖ Onboarding failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
