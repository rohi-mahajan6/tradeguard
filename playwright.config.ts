import { defineConfig, devices } from '@playwright/test';

// Local runs read .env; CI sets the same variables directly, so a missing file is fine.
try {
  process.loadEnvFile('.env');
} catch {
  // no .env file
}

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  // Tests share one database and one price feed, and each test resets both.
  // Running one at a time keeps that reset from wiping another test's data mid-run.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: !!process.env.CI,
  // allure-results is turned into an HTML report in CI; locally the Playwright HTML report is enough.
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['allure-playwright', { resultsDir: 'allure-results' }],
    // Read by tools/failure-classifier. Not in test-results/, which Playwright clears on every run.
    ['json', { outputFile: 'reports/playwright.json' }],
  ],
  use: {
    baseURL: process.env.APP_URL ?? 'http://localhost:3000',
  },
  projects: [
    {
      // Pure functions only: no app, database or browser needed.
      name: 'unit',
      testMatch: 'unit/**/*.spec.ts',
    },
    {
      name: 'api',
      testIgnore: ['unit/**', 'ui/**', 'integration/**'],
    },
    {
      name: 'ui',
      testMatch: ['ui/**/*.spec.ts', 'integration/**/*.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
      },
    },
  ],
});
