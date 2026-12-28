import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * The live contract suite (src/contract). Separate from the unit config:
 * it needs a running API and credentials, and writes data — so it is never
 * part of `pnpm test`. Its groups of tests share the admin's request rate
 * (harness.ts), so a test can take longer than it would on its own.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/contract/**/*.contract.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
