import { defineConfig } from "@playwright/test";
import {readFileSync} from "node:fs";
import {join} from "node:path";
const workspace = process.env.E2E_WORKSPACE;
if (!workspace)
  throw new Error("Use pnpm test:e2e so database and files are isolated.");
const owner = JSON.parse(readFileSync(join(workspace, "owner.json"), "utf8"));
if (!process.env.E2E_OWNER || owner.owner !== process.env.E2E_OWNER || !owner.database.startsWith(`sqlite:///${workspace}/`))
  throw new Error("Unverified E2E workspace ownership.");
const frontend = process.env.E2E_FRONTEND_URL!;
const api = process.env.E2E_API_URL!;
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 45000,
  outputDir: join(workspace, "playwright-results"),
  use: {
    baseURL: frontend,
    browserName: "chromium",
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {},
  },
  webServer: [
    {
      command:
        `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${new URL(frontend).port} --strictPort`,
      url: frontend,
      reuseExistingServer: false,
      env: { VITE_API_BASE_URL: api },
    },
  ],
});
