import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";

describe("block egress", () => {
  it("blocks dns.resolve4", () => {
    const blocker = path.join(repoRoot(), "scripts", "block-egress.cjs");
    const source = `
      const dns = require("node:dns");
      const { Resolver } = dns;
      function check(run) {
        return new Promise((resolve) => {
          try {
            const pending = run((error) => {
              resolve(error ? "error:" + error.message : "ok");
            });
            if (pending && typeof pending.then === "function") {
              pending.then(
                () => resolve("ok"),
                (error) => resolve("error:" + error.message),
              );
            }
          } catch (error) {
            resolve("throw:" + error.message);
          }
        });
      }
      (async () => {
        const resolve4 = await check((cb) => dns.resolve4("example.com", cb));
        const promised = await check(() => dns.promises.resolve4("example.com"));
        const resolver = new Resolver();
        const viaResolver = await check((cb) => resolver.resolve4("example.com", cb));
        const promisesResolver = new dns.promises.Resolver();
        const viaPromisesResolver = await check(() => promisesResolver.resolve4("example.com"));
        const reverse = await check((cb) => dns.reverse("1.1.1.1", cb));
        const promisedReverse = await check(() => dns.promises.reverse("1.1.1.1"));
        const lookupService = await check((cb) => dns.lookupService("1.1.1.1", 443, cb));
        const promisedLookup = await check(() => dns.promises.lookupService("1.1.1.1", 443));
        process.stdout.write(JSON.stringify({
          resolve4,
          promised,
          viaResolver,
          viaPromisesResolver,
          reverse,
          promisedReverse,
          lookupService,
          promisedLookup,
        }));
      })().catch((error) => {
        console.error(error);
        process.exit(1);
      });
    `;
    const stdout = execFileSync(process.execPath, ["--require", blocker, "--eval", source], {
      encoding: "utf8",
      timeout: 3000,
    });
    const result = JSON.parse(stdout) as {
      resolve4: string;
      promised: string;
      viaResolver: string;
      viaPromisesResolver: string;
      reverse: string;
      promisedReverse: string;
      lookupService: string;
      promisedLookup: string;
    };
    expect(result.resolve4).toContain("network disabled");
    expect(result.promised).toContain("network disabled");
    expect(result.viaResolver).toContain("network disabled");
    expect(result.viaPromisesResolver).toContain("network disabled");
    expect(result.reverse).toContain("network disabled");
    expect(result.promisedReverse).toContain("network disabled");
    expect(result.lookupService).toContain("network disabled");
    expect(result.promisedLookup).toContain("network disabled");
  });

  it("blocks a raw IP connect and an http request, and still reaches local Postgres", () => {
    const root = repoRoot();
    const blocker = path.join(root, "scripts", "block-egress.cjs");
    const databaseUrl =
      process.env.TEST_DATABASE_URL ??
      process.env.DATABASE_URL ??
      "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
    const source = `
      const net = require("node:net");
      const http = require("node:http");
      const pg = require("pg");

      function settle(run) {
        return new Promise((resolve) => {
          try {
            const socket = run();
            const timer = setTimeout(() => {
              socket.destroy();
              resolve("timeout");
            }, 400);
            socket.once("connect", () => {
              clearTimeout(timer);
              socket.destroy();
              resolve("connected");
            });
            socket.once("error", (error) => {
              clearTimeout(timer);
              resolve("error:" + error.message);
            });
          } catch (error) {
            resolve("throw:" + error.message);
          }
        });
      }

      (async () => {
        const raw = await settle(() => net.connect(80, "1.1.1.1"));
        const listed = await settle(() => {
          const socket = new net.Socket();
          socket.connect([{ port: 80, host: "1.1.1.1" }, null]);
          return socket;
        });
        const requested = await new Promise((resolve) => {
          try {
            const request = http.request(
              { host: "1.1.1.1", port: 80, path: "/", method: "GET" },
              () => resolve("connected"),
            );
            request.on("error", (error) => resolve("error:" + error.message));
            request.setTimeout(400, () => {
              request.destroy();
              resolve("timeout");
            });
            request.end();
          } catch (error) {
            resolve("throw:" + error.message);
          }
        });
        const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 1000 });
        let postgres = "down";
        try {
          await pool.query("SELECT 1");
          postgres = "ok";
        } catch (error) {
          postgres = "error:" + error.message;
        } finally {
          await pool.end();
        }
        process.stdout.write(JSON.stringify({ raw, listed, requested, postgres }));
      })().catch((error) => {
        console.error(error);
        process.exit(1);
      });
    `;
    const stdout = execFileSync(
      process.execPath,
      ["--require", blocker, "--input-type=commonjs", "--eval", source],
      {
        cwd: path.join(root, "api"),
        env: { ...process.env, DATABASE_URL: databaseUrl },
        encoding: "utf8",
      },
    );
    const result = JSON.parse(stdout) as {
      raw: string;
      listed: string;
      requested: string;
      postgres: string;
    };
    expect(result.raw.startsWith("throw:") || result.raw.startsWith("error:")).toBe(true);
    expect(result.raw).toContain("network disabled");
    expect(result.listed).toContain("network disabled");
    expect(result.requested).toContain("network disabled");
    expect(result.raw).not.toContain("connected");
    expect(result.postgres).toBe("ok");
  });
});
