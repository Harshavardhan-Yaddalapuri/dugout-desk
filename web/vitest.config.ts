import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@dugout-desk/api/config": path.resolve(import.meta.dirname, "../api/src/config.ts"),
      "@dugout-desk/api/rules": path.resolve(import.meta.dirname, "../api/src/rules/index.ts"),
      "@dugout-desk/api/scorecard": path.resolve(import.meta.dirname, "../api/src/scorecard/score.ts"),
      "@dugout-desk/api/reports": path.resolve(import.meta.dirname, "../api/src/reports/open.ts"),
    },
  },
  esbuild: {
    jsx: "automatic",
  },
  test: {
    environment: "node",
    include: ["test/**/*.tsx", "test/**/*.ts"],
  },
});
