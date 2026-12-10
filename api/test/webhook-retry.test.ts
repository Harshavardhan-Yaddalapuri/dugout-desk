import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { commitAlerts } from "../src/alerts/commit.js";
import { MemoryAlertSink } from "../src/alerts/sink.js";

const transition = {
  rule: "server_error",
  state: "firing" as const,
  at: "2024-06-18T12:00:00.000Z",
  detail: "server error",
};

async function listen(kind: "hang" | "fail"): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((_req, res) => {
    if (kind === "fail") {
      res.writeHead(500);
      res.end("nope");
      return;
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("stub port missing");
  }
  return {
    url: `http://127.0.0.1:${address.port}/hook`,
    close: () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function fetchViaHttp(): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return new Promise((resolve, reject) => {
      const req = http.request(target, { method: "POST" }, (res) => {
        res.resume();
        res.on("end", () => resolve(new Response(null, { status: res.statusCode ?? 500 })));
      });
      const signal = init?.signal;
      const abort = () => {
        req.destroy();
        reject(signal?.reason ?? new Error("aborted"));
      };
      if (signal?.aborted) {
        abort();
        return;
      }
      signal?.addEventListener("abort", abort, { once: true });
      req.on("error", () => abort());
      req.setHeader("content-type", "application/json");
      req.end(typeof init?.body === "string" ? init.body : "");
    });
  }) as typeof fetch;
}

afterEach(() => {
  delete process.env.ALERT_WEBHOOK_URL;
});

describe("webhook delivery", () => {
  it("retries a 500 three times and then stops", async () => {
    const stub = await listen("fail");
    const posts: string[] = [];
    const logs: string[] = [];
    const originalFetch = globalThis.fetch;
    const originalError = console.error;
    globalThis.fetch = ((input, init) => {
      posts.push("post");
      return fetchViaHttp()(input, init);
    }) as typeof fetch;
    console.error = (line?: unknown) => {
      logs.push(String(line));
    };
    process.env.ALERT_WEBHOOK_URL = stub.url;
    const alerts = new MemoryAlertSink();
    try {
      await commitAlerts(alerts, [transition]);
      await commitAlerts(alerts, []);
      await commitAlerts(alerts, []);
      expect(posts).toHaveLength(3);
      await commitAlerts(alerts, []);
      expect(posts).toHaveLength(3);
      expect(logs).toHaveLength(3);
      for (const line of logs) {
        const parsed = JSON.parse(line) as { rule?: string; state?: string };
        expect(parsed.rule).toBe("server_error");
        expect(parsed.state).toBe("firing");
        expect(line).not.toContain("nope");
        expect(line).not.toContain(stub.url);
        expect(line).not.toContain("500");
      }
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalError;
      await stub.close();
    }
  });

  it("returns when the stub never responds", async () => {
    const stub = await listen("hang");
    const logs: string[] = [];
    const originalFetch = globalThis.fetch;
    const originalError = console.error;
    globalThis.fetch = fetchViaHttp();
    console.error = (line?: unknown) => {
      logs.push(String(line));
    };
    process.env.ALERT_WEBHOOK_URL = stub.url;
    const alerts = new MemoryAlertSink();
    const started = Date.now();
    try {
      await commitAlerts(alerts, [transition]);
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(2_500);
      expect(elapsed).toBeLessThan(6_000);
      expect(logs).toHaveLength(1);
      const parsed = JSON.parse(logs[0] ?? "{}") as { rule?: string; state?: string };
      expect(parsed.rule).toBe("server_error");
      expect(parsed.state).toBe("firing");
      expect(logs[0]).not.toContain(stub.url);
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalError;
      await stub.close();
    }
  }, 8_000);
});
