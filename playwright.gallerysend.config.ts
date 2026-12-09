import { defineConfig, devices } from '@playwright/test';

// The Add to Gallery send retry check on its own (local fixture page, network faked, one browser):
//   node scripts/pw-lock.cjs run <session> -- npx playwright test --config playwright.gallerysend.config.ts
export default defineConfig({
  testDir: './e2e',
  testMatch: /gallery-send-retry\.spec\.ts/,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: [['line']],
  outputDir: 'test-results/gallery-send',
  use: { trace: 'off', video: 'off', screenshot: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
