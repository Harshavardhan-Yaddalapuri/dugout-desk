import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(webRoot, "..");
const require = createRequire(path.join(repoRoot, "api/package.json"));

type PgClient = {
  connect(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<{ rowCount: number | null }>;
  end(): Promise<void>;
};

type PgModule = {
  Client: new (config: { connectionString: string }) => PgClient;
};

const adminUrl = "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
const bundleUrl = "postgresql://dugout:dugout@127.0.0.1:5432/dugout_bundle";
const notice = readFileSync(path.join(repoRoot, "fixtures/evidence/copyright.txt"), "utf8").trim();
const glossaryLine = "These words are the product's, not MLB's.";

function decode(html: string): string {
  return html
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close();
        reject(new Error("no port"));
        return;
      }
      const { port } = address;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function ensureBundleDatabase(): Promise<void> {
  const { Client } = require("pg") as PgModule;
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const existing = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [
      "dugout_bundle",
    ]);
    if (existing.rowCount === 0) {
      await client.query("CREATE DATABASE dugout_bundle");
    }
  } finally {
    await client.end();
  }
}

function seedBundleDatabase(): void {
  execFileSync(
    "pnpm",
    ["--filter", "@dugout-desk/api", "exec", "tsx", "src/cli/seed-fixtures.ts"],
    {
      cwd: repoRoot,
      env: { ...process.env, DATABASE_URL: bundleUrl },
      stdio: "pipe",
      maxBuffer: 20 * 1024 * 1024,
    },
  );
}

function buildStandalone(): void {
  execFileSync("pnpm", ["exec", "next", "build", "--webpack"], {
    cwd: webRoot,
    env: {
      ...process.env,
      DUGOUT_STANDALONE: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: "pipe",
    maxBuffer: 20 * 1024 * 1024,
  });
}

describe("standalone bundle", () => {
  it("serves footer and glossary routes from the traced output alone", async () => {
    const tsconfigPath = path.join(webRoot, "tsconfig.json");
    const tsconfigBefore = readFileSync(tsconfigPath, "utf8");
    let child: ReturnType<typeof spawn> | undefined;
    let isolated: string | undefined;
    let logs = "";
    try {
      await ensureBundleDatabase();
      seedBundleDatabase();
      buildStandalone();

      const standalone = path.join(webRoot, ".next-standalone", "standalone");
      isolated = await mkdtemp(path.join(tmpdir(), "dugout-standalone-"));
      const port = await freePort();
      await cp(standalone, isolated, { recursive: true, dereference: true });
      const serverJs = [
        path.join(isolated, "web", "server.js"),
        path.join(isolated, "server.js"),
      ].find((file) => existsSync(file));
      if (serverJs === undefined) {
        throw new Error("standalone server.js missing");
      }
      child = spawn(process.execPath, [serverJs], {
        cwd: path.dirname(serverJs),
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          DATA_MODE: "postgres",
          DATABASE_URL: bundleUrl,
          ADMIN_TOKEN: "desk-admin-test",
          HOSTNAME: "127.0.0.1",
          PORT: String(port),
          NODE_ENV: "production",
        },
      });
      child.stdout?.on("data", (chunk: Buffer) => {
        logs += chunk.toString();
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        logs += chunk.toString();
      });

      const routes = ["/board", "/how", "/glossary", "/matchup?date=2024-06-18&gamePk=618", "/ops"];
      for (const route of routes) {
        const response = await waitForHttp(`http://127.0.0.1:${port}${route}`, route === "/ops");
        const body = decode(response.body);
        const detail = `${route} status ${response.status}\n${body.slice(0, 800)}\n${logs.slice(-800)}`;
        expect(response.status, detail).toBe(200);
        expect(body, detail).toContain(notice);
        if (route === "/glossary") {
          expect(body, detail).toContain(glossaryLine);
        }
      }
    } finally {
      if (child?.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
      if (isolated !== undefined) {
        await rm(isolated, { recursive: true, force: true });
      }
      writeFileSync(tsconfigPath, tsconfigBefore);
    }
  }, 300_000);
});

function requestOnce(url: string, admin: boolean): Promise<{ status: number; body: string }> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: "GET",
        headers: admin ? { "x-admin-token": "desk-admin-test" } : undefined,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function waitForHttp(url: string, admin: boolean): Promise<{ status: number; body: string }> {
  const started = Date.now();
  let lastError: unknown;
  while (Date.now() - started < 30_000) {
    try {
      return await requestOnce(url, admin);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error(`server did not accept ${url}: ${String(lastError)}`);
}
