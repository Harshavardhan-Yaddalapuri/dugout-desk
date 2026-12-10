import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@dugout-desk/api/config": path.resolve(import.meta.dirname, "../api/src/config.ts"),
      "@dugout-desk/api/window": path.resolve(import.meta.dirname, "../api/src/mlb/window.ts"),
      "@dugout-desk/api/live": path.resolve(import.meta.dirname, "../api/src/live/index.ts"),
      "@dugout-desk/api/matchup": path.resolve(import.meta.dirname, "../api/src/matchup/grid.ts"),
      "@dugout-desk/api/mlb": path.resolve(import.meta.dirname, "../api/src/mlb/client.ts"),
      "@dugout-desk/api/repository": path.resolve(
        import.meta.dirname,
        "../api/src/repository/create.ts",
      ),
      "@dugout-desk/api/paths": path.resolve(import.meta.dirname, "../api/src/paths.ts"),
      "@dugout-desk/api/roster": path.resolve(import.meta.dirname, "../api/src/domain/roster.ts"),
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
