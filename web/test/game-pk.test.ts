import { describe, expect, it } from "vitest";
import { parseGamePk } from "../lib/game-pk";

describe("game pk", () => {
  it("rejects a value that is not a positive safe integer", () => {
    expect(parseGamePk("100000000000000000000")).toBeNull();
    expect(parseGamePk("0")).toBeNull();
    expect(parseGamePk("-4")).toBeNull();
    expect(parseGamePk("nope")).toBeNull();
    expect(parseGamePk("1.5")).toBeNull();
    expect(parseGamePk("8101")).toBe(8101);
  });
});
