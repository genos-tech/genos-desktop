import { defineConfig } from "@playwright/test";

export default defineConfig({
    testDir: "test/e2e",
    // One app at a time: it takes a system-wide shortcut and a single-instance lock.
    workers: 1,
    timeout: 60_000,
    reporter: [["list"]],
});
