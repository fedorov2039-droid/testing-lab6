import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: { timeout: 5_000 },
  forbidOnly: ci,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: ci ? [['list']] : [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['junit', { outputFile: 'junit.xml' }],
  ],
  use: {
    baseURL: 'https://testing.mtuci.tech',
    locale: 'ru-RU',
    trace: ci ? 'off' : 'retain-on-failure',
    screenshot: ci ? 'off' : 'only-on-failure',
    video: ci ? 'off' : 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
