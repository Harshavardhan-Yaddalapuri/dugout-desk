import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testIgnore: "demo.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3000",
    ...devices["Desktop Chrome"],
  },
  webServer: [
    {
      command: "pnpm exec next start --hostname 127.0.0.1 --port 3000",
      url: "http://127.0.0.1:3000",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        DATA_MODE: "postgres",
        DATABASE_URL:
          process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout",
        ADMIN_TOKEN: "desk-admin-test",
        DUGOUT_TEST_ROUTES: "1",
        DUGOUT_OPS_INTERVAL_MS: "1000",
      },
    },
    {
      command: "pnpm exec next start --hostname 127.0.0.1 --port 3001",
      url: "http://127.0.0.1:3001/glossary",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        DATA_MODE: "fixtures",
      },
    },
  ],
});
