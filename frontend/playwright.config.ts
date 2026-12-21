import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PLAYWRIGHT_PORT || 3100);
const MOCK_PORT = Number(process.env.MOCK_BACKEND_PORT || 18080);
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${PORT}`;
const E2E_SECRET = "e2e-test-secret";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium-desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: [
    {
      command: "node tests/e2e/mock-backend.mjs",
      url: `http://127.0.0.1:${MOCK_PORT}/__e2e/health`,
      reuseExistingServer: !process.env.CI,
      env: {
        MOCK_BACKEND_PORT: String(MOCK_PORT),
      },
    },
    {
      command: `npx next start -H 127.0.0.1 -p ${PORT}`,
      url: `${BASE_URL}/phimhay`,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        API_INTERNAL_URL: `http://127.0.0.1:${MOCK_PORT}`,
        VIEWER_SESSION_SECRET: E2E_SECRET,
        ADULT_GATE_SECRET: E2E_SECRET,
        OPAQUE_URL_SECRET: E2E_SECRET,
      },
    },
  ],
});
