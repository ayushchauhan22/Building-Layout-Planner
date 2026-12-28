import { defineConfig } from "@playwright/test";

// End-to-end tests run against the REAL app: Vite dev server (5173) + Spring Boot backend (8080).
// Use the in-memory H2 profile so no real data is touched:
//   cd backend && mvn spring-boot:run -Pe2e -Dspring-boot.run.profiles=e2e
//   cd frontend && npm run dev
//   npm run e2e          (uses the Chrome that is already installed; set E2E_CHANNEL=msedge to use Edge)
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "e2e-results.json" }]],
  use: {
    baseURL: process.env.E2E_ORIGIN || "http://localhost:5173",
    channel: process.env.E2E_CHANNEL || "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
