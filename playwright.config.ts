import { defineConfig, devices } from '@playwright/test';

const runtimeEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } })
  .process?.env ?? {};
const browserChannel = runtimeEnv.PLAYWRIGHT_CHANNEL || 'msedge';
const skipServer = runtimeEnv.PW_SKIP_SERVER === '1';
const e2ePort = runtimeEnv.E2E_PORT || '4175';
const baseURL = runtimeEnv.E2E_BASE_URL || `http://127.0.0.1:${e2ePort}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure'
  },
  webServer: skipServer ? undefined : {
    command: `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${e2ePort} --strictPort --configLoader runner`,
    url: baseURL,
    reuseExistingServer: false
  },
  projects: [
    {
      name: 'mobile',
      use: {
        ...devices['Desktop Chrome'],
        channel: browserChannel,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true
      }
    },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: browserChannel } }
  ]
});
