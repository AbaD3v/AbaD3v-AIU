import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./tests/e2e",
  forbidOnly: !!process.env.CI,
  use: { baseURL, browserName: "chromium", trace: "retain-on-failure" },
  webServer: {
    command: "npm start -- --listen tcp://127.0.0.1:4173 --no-port-switching --no-clipboard",
    env: { NO_UPDATE_CHECK: "1" },
    url: baseURL,
  },
});
