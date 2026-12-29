import { defineConfig, devices } from "@playwright/test";

const port = 3211;

// Runs against the production build: `npm run build` first.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  // The maths engine takes several seconds to load on a slow or busy machine.
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${port}`,
    // No film strip: where pages are drawn in software, filming four at once leaves the maths engine too little
    // of the processor to answer in time. A picture is taken when a test fails instead.
    trace: { mode: "retain-on-failure", screenshots: false },
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
  },
  // A leftover server would serve a build that no longer exists on disk.
  webServer: { command: `npm run start -- --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false },
});
