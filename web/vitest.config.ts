import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@dugout-desk/api/rules": path.resolve(import.meta.dirname, "../api/src/rules/index.ts"),
      "@dugout-desk/api/gameday": path.resolve(import.meta.dirname, "../api/src/gameday/schedule.ts"),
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
