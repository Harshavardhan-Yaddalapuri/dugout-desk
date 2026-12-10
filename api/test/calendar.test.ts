import { describe, expect, it } from "vitest";
import { isCalendarDate } from "../src/mlb/window.js";

describe("calendar date", () => {
  it("rejects impossible days and accepts a real leap day", () => {
    expect(isCalendarDate("2024-02-31")).toBe(false);
    expect(isCalendarDate("2024-13-40")).toBe(false);
    expect(isCalendarDate("2023-02-29")).toBe(false);
    expect(isCalendarDate("")).toBe(false);
    expect(isCalendarDate("nope")).toBe(false);
    expect(isCalendarDate("2024-02-29")).toBe(true);
    expect(isCalendarDate("2024-06-18")).toBe(true);
  });
});
