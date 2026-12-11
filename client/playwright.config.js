import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_TEST_PORT ?? 4173);
const baseURL = `http://localhost:${port}`;
export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: `npm run dev -- --host localhost --port ${port} --strictPort --bypass-lock`,
    url: baseURL,
  },
});
