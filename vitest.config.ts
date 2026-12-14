import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so tests run from the repo root, not src/client.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
