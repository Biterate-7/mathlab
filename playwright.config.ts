import { defineConfig, devices } from "@playwright/test";

const port = 3211;
const claudePort = 3212;

// Runs against the production build: `npm run build` first.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  // The maths engine takes several seconds to load on a slow or busy machine.
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  projects: [
    { name: "app", testIgnore: "**/hands.spec.ts" },
    // Finds hands in software, which takes most of a computer, so it has to wait until nothing else runs.
    // By itself: npx playwright test --project=hands --no-deps
    { name: "hands", testMatch: "**/hands.spec.ts", dependencies: ["app"] },
  ],
  // A leftover server would serve a build that no longer exists on disk.
  webServer: [
    { command: `node tests/e2e/fake-claude.mts ${claudePort}`, url: `http://127.0.0.1:${claudePort}`, reuseExistingServer: false },
    {
      command: `npm run start -- --port ${port}`,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      // Commands go to the stand-in, never to the real service.
      env: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${claudePort}`, ANTHROPIC_API_KEY: "test-key", MATHLAB_MODEL: "", MATHLAB_REQUESTS_PER_MINUTE: "600" },
    },
  ],
});
