import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

/** Tests that call the real Claude API. They cost money, so only `npm run test:live` runs them. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["tests/live/**/*.test.ts"], environment: "node", testTimeout: 180_000, maxConcurrency: 3, env: loadEnv("", process.cwd(), ["ANTHROPIC_", "MATHLAB_"]) },
});
