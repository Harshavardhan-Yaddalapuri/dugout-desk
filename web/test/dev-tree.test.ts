import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(webRoot, "..");
const require = createRequire(path.join(webRoot, "package.json"));

type WriteDeclarations = (input: {
  baseDir: string;
  distDir: string;
  imageImportsEnabled: boolean;
  hasPagesDir: boolean;
  hasAppDir: boolean;
  strictRouteTypes: boolean;
  typedRoutes: boolean;
}) => Promise<void>;

describe("generated Next files", () => {
  it("leaves git status clean after a dev write and a build write", async () => {
    const { writeAppTypeDeclarations } =
      require("next/dist/lib/typescript/writeAppTypeDeclarations.js") as {
        writeAppTypeDeclarations: WriteDeclarations;
      };
    const { writeAgentFiles } = require("next/dist/server/lib/generate-agent-files.js") as {
      writeAgentFiles: (dir: string) => unknown;
    };
    const declaration = {
      baseDir: webRoot,
      imageImportsEnabled: true,
      hasPagesDir: false,
      hasAppDir: true,
      strictRouteTypes: false,
      typedRoutes: false,
    };
    await writeAppTypeDeclarations({ ...declaration, distDir: ".next" });
    await writeAppTypeDeclarations({ ...declaration, distDir: ".next/dev" });
    writeAgentFiles(webRoot);
    const status = execSync("git status --porcelain -- web/next-env.d.ts web/AGENTS.md", {
      cwd: repoRoot,
      encoding: "utf8",
    });
    expect(status).toBe("");
  });
});
