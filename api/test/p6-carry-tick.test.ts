import { describe, expect, it } from "vitest";
import { resetTickGate, scheduleTick } from "../src/observe/boot.js";

describe("ops ticker", () => {
  it("skips a tick while the previous one is running", async () => {
    resetTickGate();
    let started = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    scheduleTick(async () => {
      started += 1;
      await gate;
    });
    scheduleTick(async () => {
      started += 1;
    });
    expect(started).toBe(1);
    release();
    await gate;
    await Promise.resolve();
    scheduleTick(async () => {
      started += 1;
    });
    expect(started).toBe(2);
  });
});
