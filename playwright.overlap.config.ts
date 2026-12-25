import { defineConfig, devices } from '@playwright/test';

// The "nothing may overlap" sweep on its own (no video or trace, one browser):
//   npx playwright test --config playwright.overlap.config.ts
export default defineConfig({
  testDir: './e2e',
  testMatch: /(no-overlap-every-page|shared-back-home|back-goes-back|live-screens-note-no-overlap|chazara-cycle-screens)\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : 2,
  reporter: [['line'], ['json', { outputFile: 'test-results/overlap-results.json' }]],
  outputDir: 'test-results/overlap',
  use: { trace: 'off', video: 'off', screenshot: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } } }],
});
