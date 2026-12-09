import { execFile } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

test("the README quickstart serves the board without Postgres", async () => {
  const script = path.resolve(import.meta.dirname, "../../scripts/check-quickstart.sh");
  const output = await new Promise<string>((resolve, reject) => {
    execFile(
      "bash",
      [script],
      {
        env: {
          ...process.env,
          DATA_MODE: "fixtures",
          DATABASE_URL: "",
          QUICKSTART_PORT: "3010",
        },
        timeout: 60_000,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`${error.message}\n${stdout}\n${stderr}`));
          return;
        }
        resolve(stdout);
      },
    );
  });
  expect(output).toContain("quickstart /board ok");
});
