import { defineConfig, devices } from '@playwright/test'

const externalURL = process.env.E2E_BASE_URL?.trim()
const port = Number(process.env.E2E_PORT ?? 4174)
if (!externalURL && (!Number.isInteger(port) || port < 1 || port > 65535)) {
  throw new Error('E2E_PORT 必须是 1 到 65535 之间的整数')
}
const baseURL = externalURL || `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests-e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    video: process.env.CI ? 'on-first-retry' : 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile-safari',
      testMatch: /mobile\./,
      use: { ...devices['iPhone 13'] },
    },
  ],
  webServer: externalURL
    ? undefined
    : {
        command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 60_000,
      },
})
