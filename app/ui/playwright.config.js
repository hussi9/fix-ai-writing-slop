import {defineConfig, devices} from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  use: {baseURL: 'http://127.0.0.1:8766', trace: 'retain-on-failure'},
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
  webServer: {
    command: 'python3 -B ../server.py --port 8766',
    url: 'http://127.0.0.1:8766/api/status',
    reuseExistingServer: false,
  },
});
