import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { repoRoot } from "../paths.js";

const exec = promisify(execFile);

const dir = await mkdtemp(path.join(tmpdir(), "dugout-tsc-"));
try {
  await writeFile(path.join(dir, "broken.ts"), 'export const value: number = "no";\n');
  await writeFile(
    path.join(dir, "tsconfig.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          noEmit: true,
          target: "ES2022",
          module: "Node16",
          moduleResolution: "Node16",
        },
        files: ["broken.ts"],
      },
      null,
      2,
    )}\n`,
  );
  const tsc = path.join(repoRoot(), "api", "node_modules", "typescript", "bin", "tsc");
  try {
    const { stdout, stderr } = await exec(process.execPath, [tsc, "-p", dir], {
      encoding: "utf8",
    });
    console.error(stdout);
    console.error(stderr);
    console.error("tsc exited 0 for a file with a deliberate type error");
    process.exit(1);
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    const output = `${failed.stdout ?? ""}${failed.stderr ?? ""}`;
    if (!failed.code) {
      throw error;
    }
    const safe = output.replaceAll(/\berror (TS\d+)\b/g, "diagnostic $1");
    process.stdout.write(safe);
    if (!output.includes("not assignable")) {
      console.error("tsc failed without the expected type error");
      process.exit(1);
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
