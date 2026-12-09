import { describe, expect, it } from "vitest";
import { formatAge, freshness } from "../src/rules/freshness.js";

const generatedAt = "2024-06-18T15:00:00.000Z";

describe("formatAge", () => {
  it.each([
    [0, "0 minutes"],
    [1, "1 minute"],
    [59, "59 minutes"],
    [60, "1 hour"],
    [61, "1 hour 1 minute"],
    [121, "2 hours 1 minute"],
  ])("%i minutes reads %s", (minutes, text) => {
    expect(formatAge(minutes)).toBe(text);
  });
});

describe("freshness", () => {
  it("stays quiet inside the schedule and roster windows", () => {
    const view = freshness({
      generatedAt,
      now: "2024-06-18T16:30:00.000Z",
    });
    expect(view.banner).toBeNull();
    expect(view.scheduleStale).toBe(false);
    expect(view.rosterStale).toBe(false);
  });

  it("names the schedule at 2 hours and the roster at 3", () => {
    const schedule = freshness({
      generatedAt,
      now: "2024-06-18T17:30:00.000Z",
    });
    expect(schedule.scheduleStale).toBe(true);
    expect(schedule.rosterStale).toBe(false);
    expect(schedule.banner).toBe("Data is 2 hours 30 minutes old. Affected: schedule.");
    const both = freshness({
      generatedAt,
      now: "2024-06-18T18:20:00.000Z",
    });
    expect(both.banner).toBe("Data is 3 hours 20 minutes old. Affected: schedule, roster.");
  });
});
