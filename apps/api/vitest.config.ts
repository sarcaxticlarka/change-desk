import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./tests/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 20000,
    env: {
      NODE_ENV: "test",
      DB_PROVIDER: "sqlite",
      DATABASE_URL: "file:../test.db",
      JWT_SECRET: "test-secret-test-secret-test-secret-0123456789",
      SEED_DEFAULT_PASSWORD: "TestPassw0rd!",
      AI_API_KEY: "",
      DEMO_MODE: "false",
    },
  },
});
