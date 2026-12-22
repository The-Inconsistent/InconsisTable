import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { defineBddConfig } from "playwright-bdd";

// The stack under test: E2E_WEB_URL and API_URL when set (CI), else the run `verify-inconsistable`'s `stack.ts up`
// started. Never the dev stack: a scenario makes rooms and people, and the dev database keeps the sample data.
const run = new URL("../../.verify/current.json", import.meta.url);
const current = existsSync(run) ? (JSON.parse(readFileSync(run, "utf8")) as { webUrl: string; apiUrl: string }) : null;
process.env.E2E_WEB_URL ??= current?.webUrl;
const webUrl = process.env.E2E_WEB_URL;
process.env.API_URL ??= current?.apiUrl;
if (!webUrl || !process.env.API_URL)
  throw new Error(
    "No stack: run `bun .claude/skills/verify-inconsistable/scripts/stack.ts up`, or set E2E_WEB_URL and API_URL",
  );

export default defineConfig({
  testDir: defineBddConfig({ features: "features/**/*.feature", steps: "steps/**/*.ts" }),
  globalSetup: "./warm.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // CI: the hosted runner has four cores, and the api, the web and Postgres share them with the browsers.
  workers: process.env.CI ? 3 : 4,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: webUrl, trace: "retain-on-failure", screenshot: "only-on-failure" },
});
