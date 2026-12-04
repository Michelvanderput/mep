import { defineConfig, devices } from "@playwright/test";

// Draait de echte beheer-app (Vite) tegen de lokale API met een in-memory database (PGlite) en
// voorbeelddata. Elke test maakt zijn eigen zaak aan, zodat tests elkaar niet storen.
export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    locale: "nl-NL",
    trace: process.env.CI ? "retain-on-failure" : "off",
    ...devices["Pixel 7"],
  },
  projects: [{ name: "mobiel", use: {} }],
  webServer: [
    {
      command: "pnpm --filter @mep/api dev:local",
      cwd: "../..",
      url: "http://127.0.0.1:8787/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "pnpm --filter @mep/admin exec vite --host 127.0.0.1",
      cwd: "../..",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
