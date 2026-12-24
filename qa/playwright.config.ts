import { defineConfig } from "@playwright/test";

/**
 * End-to-end QA against ALREADY RUNNING servers (no webServer is started):
 *   API http://localhost:4002/api/v1 (isolated QA MySQL), admin http://localhost:3102, customer http://localhost:3103.
 * Run from the repo root: npx playwright test -c qa/playwright.config.ts
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./.artifacts/test-results",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  reporter: [["list"], ["json", { outputFile: "./.artifacts/report.json" }]],
  use: {
    viewport: { width: 1440, height: 900 },
    actionTimeout: 60_000,
    navigationTimeout: 150_000,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
  },
});
