import { describe, expect, it } from "vitest";
import { POST } from "../app/api/client-error/route";

function post(ip: string) {
  return POST(
    new Request("http://127.0.0.1:3000/api/client-error", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "127.0.0.1:3000",
        "x-dugout-socket": ip,
      },
      body: JSON.stringify({ message: "client boom", route: "/board" }),
    }),
  );
}

describe("client error rate limit", () => {
  it("accepts 12 distinct clients and rejects the 11th from one of them", async () => {
    const ips = Array.from({ length: 12 }, (_, index) => `10.8.0.${index + 1}`);
    for (const ip of ips) {
      expect((await post(ip)).status).toBe(204);
    }
    const heavy = ips[0] ?? "10.8.0.1";
    for (let index = 0; index < 9; index += 1) {
      expect((await post(heavy)).status).toBe(204);
    }
    expect((await post(heavy)).status).toBe(429);
  });
});
