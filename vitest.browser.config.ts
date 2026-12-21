import { defineConfig } from "vitest/config";

/** Browser tests. They use no real model: every name starts with NO MODEL or STUB. */
export default defineConfig({
  test: {
    include: ["test/browser/*.browser.ts"], maxWorkers: 2, testTimeout: 40_000, hookTimeout: 90_000,
    reporters: ["verbose", ["json", { outputFile: "reports/browser-tests.json" }]],
  },
});
