import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Run against out/ built with http://127.0.0.1:54321 and sb_publishable_test.
export default defineConfig(base, { testDir: "./tests/assistant" });
