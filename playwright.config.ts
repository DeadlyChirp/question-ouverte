import { defineConfig, devices } from "@playwright/test";

/** Runs against the production build. Stop any other server on the project port first. */
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 60_000 },
  reporter: "list",
  use: { baseURL: "http://localhost:5184", locale: "fr-FR" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 375, height: 740 } } },
  ],
  webServer: { command: "npx vite preview --port 5184 --strictPort", url: "http://localhost:5184", reuseExistingServer: true },
});
