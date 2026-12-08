import { defineConfig, devices } from '@playwright/test';

// Local browser runs share ONE lock (D:/GitHub/_pwtools/playwright.lock). CI has its own machine and needs none.
if (!process.env.CI && !process.env.FTT_PW_LOCK_HELD) {
  console.warn('WARNING: not running under the shared Playwright lock. Run: node scripts/pw-lock.cjs run <your-session-name> -- <this command>');
}

// Unattended checks against the isolated staging site (issue #390).
// Kept separate from playwright.config.ts so the normal PR suite never
// calls the network, and these checks never run against local files.
export default defineConfig({
  testDir: './e2e-staging',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // One retry absorbs a single network blip without opening an issue.
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90000,
  reporter: [
    ['line'],
    ['json', { outputFile: 'staging-results/results.json' }],
    // The "Staging browser tests" workflow uploads this report (no traces or videos, so no typed passcodes).
    ...(process.env.FTT_CI_HTML ? [['html', { outputFolder: 'staging-results/report', open: 'never' }] as ['html', { outputFolder: string; open: 'never' }]] : []),
  ],
  outputDir: 'staging-results/evidence',
  use: {
    // Traces and videos would record typed passcodes, so they stay off.
    // Failure screenshots show the passcode box only as dots.
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
        },
      },
    },
    // Firefox and WebKit run only when asked for (--project=firefox / --project=webkit).
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
