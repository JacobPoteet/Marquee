import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so tests run from the repo root, not src/client.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // The journal's tests start a dozen programs each, which takes longer than
    // the usual 5 seconds on a busy PC.
    testTimeout: 30_000,
  },
});
