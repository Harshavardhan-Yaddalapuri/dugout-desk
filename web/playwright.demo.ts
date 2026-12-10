import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testMatch: "demo.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  outputDir: "demo-results",
  use: {
    baseURL: "http://127.0.0.1:3040",
    video: "on",
    viewport: { width: 1280, height: 720 },
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "pnpm exec next start --hostname 127.0.0.1 --port 3040",
    url: "http://127.0.0.1:3040/board",
    timeout: 60_000,
    env: {
      ...process.env,
      DATA_MODE: "fixtures",
    },
  },
});
