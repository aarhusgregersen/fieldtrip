import { defineConfig } from "vitest/config";

export default defineConfig({
  ssr: { resolve: { conditions: ["@fieldtripjs/source", "module", "node", "development|production"] } },
  test: { include: ["test/**/*.test.ts"] },
});
