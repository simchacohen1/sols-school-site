import { defineConfig, devices } from '@playwright/test';

// The "Report a bug" button's browser check on its own (local synthetic site, one browser):
//   node scripts/pw-lock.cjs run <session> -- npx playwright test --config playwright.reportbug.config.ts
export default defineConfig({
  testDir: './e2e',
  testMatch: /report-bug-button\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 2,
  timeout: 60_000,
  reporter: [['line']],
  outputDir: 'test-results/report-bug',
  use: { trace: 'off', video: 'off', screenshot: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } } }],
});
