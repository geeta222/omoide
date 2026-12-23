import { defineConfig, devices } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * End-to-end tests: real browsers against the real API and relay.
 * Starts its own API (on a throwaway SQLite database) and Vite dev server.
 *
 *   npx playwright install chromium   (once)
 *   npm run e2e
 */
const API_PORT = 8100
const WEB_PORT = 5180
const python =
  process.env.E2E_PYTHON ?? (process.platform === 'win32' ? '..\\backend\\.venv\\Scripts\\python.exe' : 'python')
const db = join(tmpdir(), `omoide-e2e-${process.pid}.db`).replace(/\\/g, '/')

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1400, height: 900 },
  },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --port ${API_PORT}`,
      cwd: '../backend',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { OMOIDE_DATABASE_URL: `sqlite:///${db}`, OMOIDE_CORS_ORIGINS: `http://localhost:${WEB_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      // VITE_AI_FAKE: mood & search use a stand-in instead of downloading the models (see fakeAi.ts).
      env: { VITE_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`, VITE_AI_FAKE: '1' },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
