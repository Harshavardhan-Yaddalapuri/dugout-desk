import { describe, expect, it } from "vitest";
import { optionState } from "../src/domain/option.js";
import { parsePeople } from "../src/ingest/parse.js";
import { applySnapshot, type StintRow } from "../src/ingest/stints.js";

const open = (overrides: Partial<StintRow> = {}): StintRow => ({
  personId: 1,
  teamId: 10,
  fromDate: "2024-04-01",
  toDate: null,
  rosterType: "active",
  position: "P",
  statusCode: "A",
  statusDescription: "Active",
  ...overrides,
});

describe("roster stints", () => {
  it("opens a stint for a new player and keeps it on a second snapshot", () => {
    const snapshot = {
      teamId: 10,
      rosterType: "active",
      date: "2024-06-30",
      players: [
        {
          personId: 2,
          position: "CF",
          statusCode: "A",
          statusDescription: "Active",
        },
      ],
    };
    const first = applySnapshot([], snapshot);
    expect(first).toEqual([
      {
        personId: 2,
        teamId: 10,
        fromDate: "2024-06-30",
        toDate: null,
        rosterType: "active",
        position: "CF",
        statusCode: "A",
        statusDescription: "Active",
      },
    ]);
    expect(applySnapshot(first, snapshot)).toEqual(first);
  });

  it("closes a stint when the player leaves", () => {
    const next = applySnapshot([open()], {
      teamId: 10,
      rosterType: "active",
      date: "2024-06-30",
      players: [],
    });
    expect(next).toEqual([open({ toDate: "2024-06-29" })]);
  });

  it("closes one team and opens the next when a player changes teams", () => {
    const next = applySnapshot([open()], {
      teamId: 20,
      rosterType: "active",
      date: "2024-06-30",
      players: [{ personId: 1, position: "P", statusCode: "A", statusDescription: "Active" }],
    });
    expect(next).toEqual([
      open({ toDate: "2024-06-29" }),
      open({
        teamId: 20,
        fromDate: "2024-06-30",
        toDate: null,
      }),
    ]);
    const ranges = next.map((row) => [row.fromDate, row.toDate ?? "9999-12-31"]);
    expect(ranges[0]?.[1] < (ranges[1]?.[0] ?? "")).toBe(true);
  });
});

describe("option state", () => {
  it("maps the codes the feed has shown and leaves the rest unknown", () => {
    expect(optionState("A")).toBe("active");
    expect(optionState("RM")).toBe("reassigned-to-minors");
    expect(optionState("D15")).toBe("injured-list");
    expect(optionState("D60")).toBe("injured-list");
    expect(optionState("D10")).toBe("injured-list");
    expect(optionState("OPT")).toBe("unknown");
    expect(optionState(null)).toBe("unknown");
    expect(optionState(undefined)).toBe("unknown");
    for (const code of ["A", "RM", "D15", "D60", "D10", "OPT", null]) {
      expect(optionState(code)).not.toBe("eligible");
    }
  });
});

describe("people parse", () => {
  it("reads bats and throws and leaves a missing hand null", () => {
    const body = new TextEncoder().encode(
      JSON.stringify({
        people: [
          {
            id: 608324,
            fullName: "Alex Bregman",
            batSide: { code: "R" },
            pitchHand: { code: "R" },
            primaryPosition: { abbreviation: "3B" },
            mlbDebutDate: "2016-07-25",
          },
          { id: 2, fullName: "No Hands" },
        ],
      }),
    );
    expect(parsePeople(body)).toEqual([
      {
        id: 608324,
        fullName: "Alex Bregman",
        bats: "R",
        throws: "R",
        primaryPosition: "3B",
        debut: "2016-07-25",
      },
      {
        id: 2,
        fullName: "No Hands",
        bats: null,
        throws: null,
        primaryPosition: null,
        debut: null,
      },
    ]);
  });
});
