import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export default function globalSetup(): void {
  execFileSync("pnpm", ["--filter", "@dugout-desk/api", "exec", "tsx", "src/cli/seed-fixtures.ts"], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });
}
