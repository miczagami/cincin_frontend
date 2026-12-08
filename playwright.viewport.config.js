// Viewport acceptance tests — see tests/viewport/README.md
//
// Every route at every viewport in Chromium and WebKit: no horizontal overflow, no zoom on input
// focus, the primary action reachable, touch targets of 44px. Screenshots go to
// test-results/viewports/, with an index.html grid to eyeball them.
//
// Like the smoke tests, it needs the backend on :4000 against a freshly seeded database.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/viewport',
  // Kept apart from test-results/viewports/, which Playwright would otherwise empty on each run
  outputDir: 'test-results/viewport-artifacts',
  globalSetup: './tests/viewport/globalSetup.js',
  globalTeardown: './tests/viewport/globalTeardown.js',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'off',
    screenshot: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        ...devices['Desktop Chrome'],
        viewport: null,
        // A Chromium installed elsewhere than Playwright's own, e.g. one newer than this version expects
        launchOptions: { executablePath: process.env.PW_CHROMIUM_EXECUTABLE || undefined },
      },
    },
    { name: 'webkit', use: { browserName: 'webkit', ...devices['Desktop Safari'], viewport: null } },
  ],
  webServer: {
    command: 'npm run dev -- --port 3000 --strictPort',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
